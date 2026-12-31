import { purchasableModel, rankCandidates } from "./candidate-selection.js";
import { buildExternalSearches, coreModelKeywords, scoreModelMatch } from "./pricing.js";
import {
  canonicalComponentCategory,
  inferredSpecificationGroup,
  isCompleteProductSearchItem,
  isWholeSystemItem,
} from "./quote-structure.js";
import { normalizeEvidenceText } from "./document-analysis.js";
import { explicitProductPattern } from "./requirement-refinement.js";
import { describeUnmet, requiredSpecificationNames, shoppingQueries } from "./spec-match.js";

const allowedRoles = new Set([
  "component", "peripheral", "software", "service", "complete_system", "non_price",
]);
const singleSlotCategories = new Set([
  "CASE", "MAINBOARD", "CPU", "CPU 쿨러", "POWER", "운영체제(O/S)",
]);
const essentialCategories = ["CASE", "MAINBOARD", "CPU", "CPU 쿨러", "RAM", "M.2", "POWER"];

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function finitePositive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function textTokens(value) {
  return new Set(String(value || "").toLowerCase().match(/[0-9a-z가-힣]+/g) || []);
}

function evidenceSimilarity(quote, source) {
  const normalizedQuote = normalizeEvidenceText(quote);
  const normalizedSource = normalizeEvidenceText(source);
  if (!normalizedQuote || !normalizedSource) return 0;
  if (normalizedSource.includes(normalizedQuote)) return 1;
  const quoteTokens = [...textTokens(quote)].filter((token) => token.length >= 2 || /^\d+$/.test(token));
  const sourceTokens = textTokens(source);
  if (!quoteTokens.length) return 0;
  return quoteTokens.filter((token) => sourceTokens.has(token)).length / quoteTokens.length;
}

function quantityGrounded(value, source) {
  if (value == null) return true;
  const number = Number(value);
  if (!Number.isFinite(number)) return false;
  const token = Number.isInteger(number) ? String(number) : String(number).replace(/0+$/, "").replace(/\.$/, "");
  const escaped = token.replace(".", "\\.");
  const text = String(source || "").replace(/,/g, "");
  if (new RegExp(`(?:${escaped}\\s*(?:대|개|식|세트|set|ea|본|조|장|매|라이선스)|(?:수량|qty|납품수량|1대당|장비당|시스템당)[^0-9]{0,20}${escaped}(?:[^0-9]|$))`, "i").test(text)) return true;
  // 표 형식 규격서는 수량이 단위어 없이 독립된 셀 값(예: "COOLER AIO 360MM LIQUID COOLER 1 동급 교체 가능")으로만 등장하는 경우가 많다.
  // 숫자·문자와 붙어 있지 않은 독립 토큰이면(용량·모델번호 일부가 아니라는 뜻) 근거로 인정한다.
  return new RegExp(`(?<![0-9.])${escaped}(?![0-9.a-zA-Z%])`, "i").test(text);
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function normalizeConstraint(value) {
  if (!value || typeof value !== "object") return null;
  const field = clean(value.field);
  const operator = clean(value.operator || value.op || "==");
  const constraintValue = clean(value.value);
  if (!field || !constraintValue) return null;
  return { field, operator, value: constraintValue, unit: clean(value.unit) || null };
}

function inferEvidenceIds(requirement, blocks) {
  const known = new Map(blocks.map((block) => [block.id, block]));
  const supplied = unique((requirement.evidenceBlockIds || []).map(String)).filter((id) => known.has(id));
  if (supplied.length) return supplied;
  const quote = clean(requirement.evidence);
  if (!quote) return [];
  return blocks
    .map((block) => ({ id: block.id, score: evidenceSimilarity(quote, block.text) }))
    .filter((item) => item.score >= 0.65)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((item) => item.id);
}

function requirementIdentity(requirement) {
  const category = canonicalComponentCategory(requirement);
  const group = inferredSpecificationGroup(requirement) || "공통 품목";
  return `${group}\u0000${category}`;
}

function sameRequirement(left, right) {
  if (requirementIdentity(left) !== requirementIdentity(right)) return false;
  const leftText = normalizeEvidenceText(left.condition);
  const rightText = normalizeEvidenceText(right.condition);
  if (leftText && rightText && (leftText === rightText || leftText.includes(rightText) || rightText.includes(leftText))) return true;
  const sharedEvidence = left.evidenceBlockIds.some((id) => right.evidenceBlockIds.includes(id));
  if (!sharedEvidence) return false;
  return scoreModelMatch(left.condition, right.condition).matchScore >= 75;
}

function mergeDuplicate(left, right) {
  const preferred = clean(right.condition).length > clean(left.condition).length ? right : left;
  const secondary = preferred === right ? left : right;
  return {
    ...preferred,
    evidence: clean(preferred.evidence).length >= clean(secondary.evidence).length ? preferred.evidence : secondary.evidence,
    evidenceBlockIds: unique([...preferred.evidenceBlockIds, ...secondary.evidenceBlockIds]),
    constraints: [...preferred.constraints, ...secondary.constraints].filter((value, index, array) =>
      index === array.findIndex((item) => JSON.stringify(item) === JSON.stringify(value))),
    searchKeywords: unique([...preferred.searchKeywords, ...secondary.searchKeywords]),
  };
}

function isFeatureOnlyRequirement(requirement) {
  // RMT(Reliable Memory Technology) 지원 여부처럼 "지원 가능한가"만 묻는 문장은
  // 별도로 구매할 부품이 아니라 같은 위치의 부품이 갖춰야 할 기능 요건이다.
  const constraints = requirement.constraints || [];
  return constraints.length > 0 && constraints.every((item) => item.operator === "exists");
}

function collapseRequirements(requirements, uncertainties) {
  const result = [];
  for (const requirement of requirements) {
    if (["complete_system", "non_price"].includes(requirement.priceRole)) {
      result.push(requirement);
      continue;
    }
    const duplicateIndex = result.findIndex((candidate) => sameRequirement(candidate, requirement));
    if (duplicateIndex >= 0) {
      result[duplicateIndex] = mergeDuplicate(result[duplicateIndex], requirement);
      continue;
    }
    const category = canonicalComponentCategory(requirement);
    const group = inferredSpecificationGroup(requirement) || "공통 품목";
    if (isFeatureOnlyRequirement(requirement)) {
      const featureTargetIndex = result.findIndex((candidate) =>
        !["complete_system", "non_price"].includes(candidate.priceRole)
        && canonicalComponentCategory(candidate) === category
        && (inferredSpecificationGroup(candidate) || "공통 품목") === group);
      if (featureTargetIndex >= 0) {
        const previous = result[featureTargetIndex];
        result[featureTargetIndex] = {
          ...previous,
          evidence: unique([previous.evidence, requirement.evidence]).join(" / "),
          evidenceBlockIds: unique([...previous.evidenceBlockIds, ...requirement.evidenceBlockIds]),
          constraints: [...previous.constraints, ...requirement.constraints],
          searchKeywords: unique([...previous.searchKeywords, ...requirement.searchKeywords]),
        };
        continue;
      }
    }
    // 구조화되지 않은 규격서는 GPU 하나의 스펙(메모리 용량·대역폭, 아키텍처, CUDA 코어 수,
    // 인터페이스·소비전력, 지원 라이브러리 등)이 여러 표 행으로 나뉘어 각각 VGA로 추출되기도 한다.
    // 이런 행은 별도 구매 품목이 아니라 이미 모델명이 확정된 VGA 항목의 부가 사양이므로 병합한다.
    if (category === "VGA" && !explicitProductPattern("VGA").test(`${requirement.condition || ""} ${requirement.evidence || ""}`)) {
      const elaborationTargetIndex = result.findIndex((candidate) =>
        !["complete_system", "non_price"].includes(candidate.priceRole)
        && canonicalComponentCategory(candidate) === "VGA"
        && (inferredSpecificationGroup(candidate) || "공통 품목") === group
        && Boolean(clean(candidate.specifiedModel)));
      if (elaborationTargetIndex >= 0) {
        const previous = result[elaborationTargetIndex];
        result[elaborationTargetIndex] = {
          ...previous,
          evidence: unique([previous.evidence, requirement.evidence]).join(" / "),
          evidenceBlockIds: unique([...previous.evidenceBlockIds, ...requirement.evidenceBlockIds]),
          constraints: [...previous.constraints, ...requirement.constraints],
          searchKeywords: unique([...previous.searchKeywords, ...requirement.searchKeywords]),
        };
        continue;
      }
    }
    const conflictIndex = result.findIndex((candidate) =>
      singleSlotCategories.has(category)
      && canonicalComponentCategory(candidate) === category
      && (inferredSpecificationGroup(candidate) || "공통 품목") === group);
    if (conflictIndex >= 0) {
      const previous = result[conflictIndex];
      // 냉각 방식처럼 서로 어긋나지 않는 문장은 충돌이 아니라 같은 부품의 추가 조건이다.
      const left = requiredSpecificationNames(previous);
      const right = requiredSpecificationNames(requirement);
      const contradicts = !left.length || !right.length ? false : right.some((item) => left.some((other) => other.name === item.name && other.required !== item.required));
      const bothNamed = Boolean(clean(previous.specifiedModel) && clean(requirement.specifiedModel));
      const describesProduct = (item) => /\d/.test(item.condition || "") || Boolean(item.specifiedModel);
      if (!contradicts && !bothNamed && !(describesProduct(previous) && describesProduct(requirement))) {
        result[conflictIndex] = {
          ...previous,
          condition: unique([clean(previous.condition), clean(requirement.condition)]).join(" / "),
          evidence: unique([previous.evidence, requirement.evidence]).join(" / "),
          evidenceBlockIds: unique([...previous.evidenceBlockIds, ...requirement.evidenceBlockIds]),
          constraints: [...previous.constraints, ...requirement.constraints],
          searchKeywords: unique([...previous.searchKeywords, ...requirement.searchKeywords]),
          quantity: previous.quantity ?? requirement.quantity,
          unitQuantity: previous.unitQuantity ?? requirement.unitQuantity,
        };
        continue;
      }
      const conditions = unique([clean(previous.condition), clean(requirement.condition)]);
      result[conflictIndex] = {
        ...previous,
        condition: conditions.join(" / "),
        evidence: unique([previous.evidence, requirement.evidence]).join(" / "),
        evidenceBlockIds: unique([...previous.evidenceBlockIds, ...requirement.evidenceBlockIds]),
        constraints: [...previous.constraints, ...requirement.constraints],
        searchKeywords: unique([...previous.searchKeywords, ...requirement.searchKeywords]),
        verificationStatus: "conflict",
        priceSearchAllowed: false,
        quantity: null,
        unitQuantity: null,
      };
      uncertainties.push(`${group} ${category}: 서로 다른 요구조건이 같은 부품 위치에 있어 담당자 확인이 필요합니다.`);
      continue;
    }
    result.push(requirement);
  }
  return result;
}

function applyGroupQuantityContext(requirements, uncertainties) {
  const groups = new Map();
  for (const item of requirements) {
    const group = item.specificationGroup || "공통 품목";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(item);
  }
  for (const [group, items] of groups) {
    const systemQuantities = unique(items.flatMap((item) => [
      finitePositive(item.systemQuantity),
      item.priceRole === "complete_system" ? finitePositive(item.quantity) : null,
    ])).map(Number);
    if (systemQuantities.length > 1) {
      uncertainties.push(`${group}: 서로 다른 납품수량(${systemQuantities.join(", ")})이 추출되어 확인이 필요합니다.`);
      continue;
    }
    const systemQuantity = systemQuantities[0] || null;
    if (!systemQuantity) continue;
    for (const item of items) {
      if (!item.systemQuantity) {
        item.systemQuantity = systemQuantity;
        item.quantityDerivation = "same_group_system_quantity";
      }
      if (!item.quantity && finitePositive(item.unitQuantity)) {
        item.quantity = systemQuantity * Number(item.unitQuantity);
        item.quantityDerivation = "group_quantity_times_unit_quantity";
      }
    }
  }
  return requirements;
}

export function verifyExtraction(extraction = {}, blocks = [], assessment = {}) {
  const blockMap = new Map(blocks.map((block) => [block.id, block]));
  const uncertainties = unique([...(extraction.uncertainties || []).map(clean), ...(assessment.reasons || [])]);
  const normalized = (extraction.requirements || []).map((item, index) => {
    const evidenceBlockIds = inferEvidenceIds(item, blocks);
    const evidenceText = evidenceBlockIds.map((id) => blockMap.get(id)?.text || "").join("\n");
    const evidenceScore = evidenceSimilarity(item.evidence, evidenceText);
    const evidenceStatus = evidenceBlockIds.length && evidenceScore >= 0.55 ? "verified" : "review";
    const requestedSystemQuantity = finitePositive(item.systemQuantity);
    const requestedUnitQuantity = finitePositive(item.unitQuantity);
    const requestedQuantity = finitePositive(item.quantity);
    const systemQuantity = requestedSystemQuantity && quantityGrounded(requestedSystemQuantity, evidenceText)
      ? requestedSystemQuantity : null;
    const unitQuantity = requestedUnitQuantity && quantityGrounded(requestedUnitQuantity, evidenceText)
      ? requestedUnitQuantity : null;
    let quantity = requestedQuantity && quantityGrounded(requestedQuantity, evidenceText) ? requestedQuantity : null;
    if (systemQuantity && unitQuantity) quantity = systemQuantity * unitQuantity;
    const priceRole = allowedRoles.has(item.priceRole) ? item.priceRole : "non_price";
    const specificationGroup = clean(item.specificationGroup) || inferredSpecificationGroup(item) || null;
    const condition = clean(item.condition);
    const constraints = (item.constraints || []).map(normalizeConstraint).filter(Boolean);
    const searchKeywords = unique([
      ...(item.searchKeywords || []).map(clean),
      ...coreModelKeywords(condition),
      ...constraints.flatMap((constraint) => coreModelKeywords(`${constraint.value} ${constraint.unit || ""}`)),
    ]).slice(0, 12);
    if (evidenceStatus !== "verified") uncertainties.push(
      `${specificationGroup || "공통"} ${item.category || "요구사항"}: 원문 근거 위치를 자동 확정하지 못했습니다.`);
    if (requestedSystemQuantity && !systemQuantity) uncertainties.push(
      `${specificationGroup || "공통"}: 납품수량 ${requestedSystemQuantity}의 원문 근거를 재확인해야 합니다.`);
    if (requestedUnitQuantity && !unitQuantity) uncertainties.push(
      `${specificationGroup || "공통"} ${item.category || "부품"}: 1대당 수량 ${requestedUnitQuantity}의 원문 근거를 재확인해야 합니다.`);
    return {
      ...item,
      id: clean(item.id) || `REQ-${String(index + 1).padStart(3, "0")}`,
      category: canonicalComponentCategory({ ...item, condition }),
      condition,
      quantity,
      specificationGroup,
      unitQuantity,
      systemQuantity,
      priceRole,
      evidence: clean(item.evidence),
      evidenceBlockIds,
      evidenceLocations: evidenceBlockIds.map((id) => blockMap.get(id)?.location).filter(Boolean),
      evidenceStatus,
      evidenceScore: Math.round(evidenceScore * 100),
      constraints,
      searchKeywords,
      confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0)),
      verificationStatus: evidenceStatus,
      priceSearchAllowed: evidenceStatus === "verified" && item.bundledUnitPrice == null && priceRole !== "complete_system" && priceRole !== "non_price",
    };
  });
  const requirements = applyGroupQuantityContext(collapseRequirements(normalized, uncertainties), uncertainties);
  return {
    ...extraction,
    requirements,
    uncertainties: unique(uncertainties),
    documentAnalysis: {
      structureScore: assessment.score ?? null,
      mode: assessment.mode || "enhanced_prose",
      blockCount: blocks.length,
      verifiedRequirementCount: requirements.filter((item) => item.verificationStatus === "verified").length,
      reviewRequirementCount: requirements.filter((item) => item.verificationStatus !== "verified").length,
    },
  };
}

function candidateRequirementId(candidate) {
  return candidate.requirementId || candidate.requirement?.id || null;
}

// 검색창에 넣을 수 있는 짧은 검색어를 만든다. 규격 문장 전체를 넣으면 검색 결과가 나오지 않는다.
function manualSearchTerm(requirement) {
  const profile = requirement.searchProfile || {};
  const short = shoppingQueries(requirement)[0] || clean(requirement.condition || requirement.evidence);
  if (requirement.specifiedModel) return requirement.specifiedModel;
  return short.length <= 40 ? short : clean(`${canonicalComponentCategory(requirement).replace(/ 완제품$/, "")} ${(profile.requiredKeywords || []).slice(0, 3).join(" ")}`);
}

function candidateSummary(candidate) {
  return {
    model: candidate.model || candidate.matchedModel,
    specification: candidate.specification || null,
    unitPrice: Number(candidate.unitPrice) > 0 ? Number(candidate.unitPrice) : null,
    source: candidate.source || candidate.sourceName || null,
    sourceUrl: candidate.sourceUrl || null,
    checkedAt: candidate.checkedAt || null,
    selectable: candidate.selectable,
    notes: candidate.selectable ? describeUnmet(candidate.specChecks, "unknown") : candidate.rejectionReasons,
  };
}

function auditConfiguration(configuration, sourceRequirements) {
  const issues = [];
  const groups = new Map();
  for (const item of configuration) {
    const group = item.specificationGroup || "공통 품목";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(item);
  }
  for (const [group, items] of groups) {
    const completeProductItems = items.filter(isCompleteProductSearchItem);
    if (completeProductItems.length) {
      if (completeProductItems.length > 1) issues.push({ severity:"blocking", code:"DUPLICATE_COMPLETE_PRODUCT", group, category:"완제품", message:`${group}: 완제품 견적행이 ${completeProductItems.length}개로 중복되었습니다.` });
      if (!items.some((item) => finitePositive(item.systemQuantity))) issues.push({ severity:"blocking", code:"SYSTEM_QUANTITY_UNKNOWN", group, message:`${group}: 전체 납품수량을 확정하지 못했습니다.` });
      continue;
    }
    const categories = items.map((item) => canonicalComponentCategory(item)).map((category) => category === "수냉 시스템" ? "CPU 쿨러" : category);
    const coreCount = categories.filter((category) => essentialCategories.includes(category) || category === "VGA" || category === "HDD").length;
    if (coreCount >= 3) {
      for (const category of essentialCategories.filter((value) => !categories.includes(value))) {
        issues.push({ severity: "blocking", code: "ESSENTIAL_BOM_MISSING", group, category, message: `${group}: ${category} 요구사양이 문서에서 확인되지 않았습니다.` });
      }
    }
    for (const category of singleSlotCategories) {
      const count = categories.filter((value) => value === category).length;
      if (count > 1) issues.push({ severity: "blocking", code: "DUPLICATE_SINGLE_SLOT", group, category, message: `${group}: ${category}가 ${count}개 견적행으로 중복되었습니다.` });
    }
    if (!items.some((item) => finitePositive(item.systemQuantity))) {
      issues.push({ severity: "blocking", code: "SYSTEM_QUANTITY_UNKNOWN", group, message: `${group}: 전체 납품수량을 확정하지 못했습니다.` });
    }
  }
  for (const requirement of sourceRequirements) {
    if (requirement.includedInCompleteProduct || requirement.priceRole === "non_price") continue;
    if (requirement.priceRole === "complete_system" && !isCompleteProductSearchItem(requirement)) continue;
    if (requirement.verificationStatus === "conflict") issues.push({ severity: "blocking", code: "REQUIREMENT_CONFLICT", group: requirement.specificationGroup || "공통 품목", category: requirement.category, message: `${requirement.specificationGroup || "공통 품목"} ${requirement.category}: 요구조건 충돌을 확인해야 합니다.` });
    else if (requirement.verificationStatus !== "verified") issues.push({ severity: "warning", code: "EVIDENCE_REVIEW", group: requirement.specificationGroup || "공통 품목", category: requirement.category, message: `${requirement.specificationGroup || "공통 품목"} ${requirement.category}: 원문 근거를 확인해야 합니다.` });
    if (!finitePositive(requirement.unitQuantity)) issues.push({ severity: "blocking", code: "UNIT_QUANTITY_UNKNOWN", group: requirement.specificationGroup || "공통 품목", category: requirement.category, message: `${requirement.specificationGroup || "공통 품목"} ${requirement.category}: 1대당 수량을 확인해야 합니다.` });
  }
  for (const item of configuration.filter((value) => value.unitPrice == null)) {
    issues.push({ severity: "blocking", code: "PRICE_UNKNOWN", group: item.specificationGroup || "공통 품목", category: item.category, message: `${item.specificationGroup || "공통 품목"} ${item.category}: 단가를 확인하지 못했습니다.` });
  }
  for (const item of configuration.filter((value) => value.bundledUnitPrice == null && !purchasableModel(value.selectedModel))) {
    issues.push({ severity:"blocking", code:"MODEL_UNKNOWN", group:item.specificationGroup || "공통 품목", category:item.category, message:`${item.specificationGroup || "공통 품목"} ${item.category}: 실제 구매 가능한 제조사·모델을 확정하지 못했습니다.` });
  }
  for (const item of configuration) {
    const unknown = describeUnmet(item.specChecks, "unknown");
    if (unknown.length) issues.push({ severity: "warning", code: "SPEC_REVIEW", group: item.specificationGroup || "공통 품목", category: item.category, message: `${item.specificationGroup || "공통 품목"} ${item.category}: 상품 정보에서 확인하지 못한 규격이 있습니다. ${unknown.join(", ")}` });
  }
  for (const item of configuration.filter((value) => value.selectedModel && value.compatibilityStatus === "review")) {
    issues.push({ severity: "warning", code: "COMPATIBILITY_REVIEW", group: item.specificationGroup || "공통 품목", category: item.category, message: `${item.specificationGroup || "공통 품목"} ${item.category}: ${item.compatibilityNotes?.join(", ") || "선행 부품과의 호환성을 확인해야 합니다."}` });
  }
  return issues.filter((issue, index, array) => index === array.findIndex((candidate) => candidate.code === issue.code && candidate.group === issue.group && candidate.category === issue.category));
}

export function buildVerifiedQuotePlan(extraction = {}, priceCandidates = []) {
  const sourceRequirements = extraction.requirements || [];
  const quoteRequirements = sourceRequirements.filter((requirement) =>
    !requirement.includedInCompleteProduct
    && requirement.priceRole !== "non_price"
    && ((!isWholeSystemItem(requirement) && requirement.priceRole !== "complete_system") || isCompleteProductSearchItem(requirement)));
  const configuration = quoteRequirements.map((requirement) => {
    const completeProduct = isCompleteProductSearchItem(requirement);
    const isBundled = requirement.bundledUnitPrice != null;
    const { selectable, rejected } = requirement.priceSearchAllowed === false ? { selectable:[], rejected:[] }
      : rankCandidates(requirement, priceCandidates.filter((item) => candidateRequirementId(item) === requirement.id));
    const candidate = selectable[0] || null;
    const selectedModel = candidate?.model || candidate?.matchedModel || requirement.specifiedModel || requirement.bundledModel || null;
    const units = candidate?.unitsNeeded || null;
    const manualSearch = (!candidate && !isBundled && !requirement.quoteRequestReason)
      ? buildExternalSearches({ category:requirement.category, model:manualSearchTerm(requirement), productSearchMode:requirement.productSearchMode })[0]
      : null;
    const source = candidate?.sourceUrl || candidate?.source || manualSearch?.searchUrl || "";
    let status = "단가 미확인";
    if (completeProduct && candidate && Number(candidate.unitPrice) > 0) status = `완제품 판매모델 · ${candidate.compatibilityStatus === "compatible" ? "요구사양 충족 확인" : "요구사양 최종 확인 필요"} · ${candidate.status || "판매 상태 확인"}`;
    else if (completeProduct && candidate) status = `완제품 모델 확인 · 판매가격/제조사 구성견적 필요 · ${candidate.status || "가격 문의"}`;
    else if (completeProduct && requirement.specifiedModel) status = "규격서 명시 완제품 · 온라인 판매가격 또는 제조사 견적 확인 필요";
    else if (completeProduct) status = "요구사양 충족 완제품 모델 미확정 · 제조사 구성견적 필요";
    else if (requirement.quoteRequestReason) status = `제작사 견적 필요 · ${requirement.quoteRequestReason}`;
    else if (isBundled) status = requirement.bundledStatus || "베어본에 포함된 구성품 · 중복 계상 방지를 위해 단가 0원 처리";
    else if (requirement.verificationStatus === "conflict") status = "요구조건 충돌 · 원문 확인 필요";
    else if (requirement.verificationStatus === "derived" && candidate) status = `호환 구성 보완 후보 · ${candidate.status || `일치도 ${candidate.matchScore ?? 0}%`}`;
    else if (requirement.verificationStatus === "derived") status = "호환 구성 보완 · 판매 모델/단가 확인 필요";
    else if (requirement.verificationStatus !== "verified") status = "원문 근거 확인 필요";
    else if (candidate?.source === "company_price_list") status = `자사 단가표 ${candidate.matchType === "exact" ? "정확 모델" : "핵심사양 후보"} · 일치도 ${candidate.matchScore ?? 0}% · ${candidate.stock || "재고 확인"}`;
    else if (candidate) status = candidate.status || `${candidate.matchType === "exact" ? "동일모델" : "대체모델 후보"} · 일치도 ${candidate.matchScore ?? 0}%`;
    else if (requirement.specifiedModel) status = "규격서 명시 모델 · 단가 미확인";
    else if (requirement.selectionLabel) status = "핵심 규격 후보 · 판매 모델/단가 확인 필요";
    if (candidate?.specUnknown) status = `${status} · 규격 확인 필요: ${describeUnmet(candidate.specChecks, "unknown").join(", ")}`;
    if (!candidate && rejected.length) status = `${status} · 규격을 모두 채운 상품 없음, 가장 가까운 후보: ${rejected[0].model || rejected[0].matchedModel} (${rejected[0].rejectionReasons.join(", ")})`;
    if (!candidate && manualSearch) status = `${status} · ${manualSearch.sourceName} 검색으로 수동 확인 필요`;
    return {
      requirementId: requirement.id,
      category: canonicalComponentCategory(requirement),
      requirement: requirement.condition || requirement.evidence || "원문 확인 필요",
      selectedModel,
      unitPrice: isBundled ? Number(requirement.bundledUnitPrice) : (candidate && Number(candidate.unitPrice) > 0 ? Number(candidate.unitPrice) : null),
      quantity: units && finitePositive(requirement.systemQuantity) ? units * Number(requirement.systemQuantity) : finitePositive(requirement.quantity),
      source,
      status,
      specificationGroup: requirement.specificationGroup || inferredSpecificationGroup(requirement),
      unitQuantity: units || finitePositive(requirement.unitQuantity),
      systemQuantity: finitePositive(requirement.systemQuantity),
      priceRole: requirement.priceRole,
      evidence: requirement.evidence,
      evidenceBlockIds: requirement.evidenceBlockIds || [],
      evidenceLocations: requirement.evidenceLocations || [],
      verificationStatus: requirement.verificationStatus,
      searchKeywords: requirement.searchKeywords || [],
      constraints: requirement.constraints || [],
      searchProfile: requirement.searchProfile || null,
      productSearchMode: requirement.productSearchMode || null,
      completeProductType: requirement.completeProductType || null,
      componentRequirementIds: requirement.componentRequirementIds || [],
      derivedFromCompatibility: Boolean(requirement.derivedFromCompatibility),
      bundledUnitPrice: requirement.bundledUnitPrice,
      compatibilityStatus: candidate?.compatibilityStatus || null,
      compatibilityNotes: candidate?.compatibilityNotes || [],
      specChecks: candidate?.specChecks || [],
      checkedAt: candidate?.checkedAt || null,
      candidates: [...selectable.slice(0, 3), ...rejected.slice(0, 3)].map(candidateSummary),
    };
  });
  const audit = auditConfiguration(configuration, sourceRequirements);
  const blockingIssueCount = audit.filter((item) => item.severity === "blocking").length;
  const warningIssueCount = audit.filter((item) => item.severity !== "blocking").length;
  return {
    schemaVersion: "2.3",
    generatedAt: new Date().toISOString(),
    configuration,
    audit,
    quoteStatus:blockingIssueCount ? "draft" : warningIssueCount ? "review" : "ready",
    blockingIssueCount,
    warningIssueCount,
  };
}
