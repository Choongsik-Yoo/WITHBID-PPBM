// 후보 상품의 통과 여부와 순위를 한곳에서 정한다. 가격 조사, 호환성 문맥, 최종 견적이 모두 같은 기준을 쓴다.
import { evaluateCandidateCompatibility } from "./compatibility.js";
import { scoreModelMatch } from "./pricing.js";
import { canonicalComponentCategory } from "./quote-structure.js";
import { describeUnmet, evaluateSpecifications } from "./spec-match.js";

const MINIMUM_KEYWORD_MATCH = { CPU: 80, MAINBOARD: 80, VGA: 85, "운영체제(O/S)": 80, "CPU 쿨러": 70, RAM: 70, "M.2": 70, HDD: 70, POWER: 75, CASE: 75 };
const MINIMUM_SPEC_COVERAGE = 0.5;

const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
const isCompleteProduct = (requirement) => requirement.productSearchMode === "complete_product";
const modelOf = (candidate) => clean(candidate.model || candidate.matchedModel);

export function purchasableModel(value) {
  const text = clean(value);
  return Boolean(text) && !/규격\s*후보|호환\s*모델\s*확인|모델\s*미확정|검색\s*후보|적합\s*제품\s*미확정/i.test(text);
}

function minimumKeywordMatch(requirement) {
  return isCompleteProduct(requirement) ? 85 : MINIMUM_KEYWORD_MATCH[canonicalComponentCategory(requirement)] ?? 70;
}

function isRequestedModel(requirement, candidate) {
  const requested = requirement.specifiedModel || requirement.searchProfile?.exactModel || "";
  return Boolean(requested) && scoreModelMatch(requested, modelOf(candidate)).matchType === "exact";
}

export function assessCandidate(requirement, candidate, { requirePrice = !isCompleteProduct(requirement) } = {}) {
  const spec = evaluateSpecifications(requirement, candidate);
  const requestedModel = isRequestedModel(requirement, candidate);
  const exact = requestedModel || candidate.matchType === "exact";
  const keywordScore = Number(candidate.matchScore ?? scoreModelMatch(requirement.condition, `${modelOf(candidate)} ${candidate.specification || ""}`).matchScore ?? 0);
  const reasons = [];
  if (!purchasableModel(modelOf(candidate))) reasons.push("구매 가능한 모델명 없음");
  if (requirePrice && !(Number(candidate.unitPrice) > 0)) reasons.push("판매가격 없음");
  if (candidate.compatibilityStatus === "incompatible") reasons.push(...(candidate.compatibilityNotes?.filter((note) => /불일치|부족|불가|불충족/.test(note)) || []), ...(candidate.compatibilityNotes?.length ? [] : ["앞에서 고른 부품과 호환되지 않음"]));
  if (candidate.compatibilityStatus === "incompatible" && !reasons.length) reasons.push(...candidate.compatibilityNotes);
  if (spec.specStatus === "unmet") reasons.push(...describeUnmet(spec.specChecks));
  // 규격서에 없어 앱이 보완한 품목은 앞에서 고른 부품과의 호환 확인이 기준이다.
  const fitsSelectedParts = requirement.derivedFromCompatibility && candidate.compatibilityStatus === "compatible";
  if (!reasons.length && !exact && !fitsSelectedParts) {
    if (spec.specCoverage == null || (isCompleteProduct(requirement) && !spec.specMet)) {
      if (keywordScore < minimumKeywordMatch(requirement)) reasons.push(`핵심 규격 일치도 부족 (${keywordScore}%)`);
    } else if (spec.specCoverage < MINIMUM_SPEC_COVERAGE) reasons.push(`상품 정보로 확인된 핵심 규격이 절반 미만: ${describeUnmet(spec.specChecks, "unknown").join(", ")}`);
  }
  return { ...candidate, ...spec, exactModel: exact, requestedModel, keywordScore, selectable: !reasons.length, rejectionReasons: [...new Set(reasons)] };
}

// 규격을 모두 채운 상품끼리는 명시 모델, 자사 단가표, 확인된 규격 비율, 호환 확인, 낮은 가격 순으로 고른다.
export function rankCandidates(requirement, candidates = []) {
  const seen = new Set();
  const assessed = candidates.map((candidate) => assessCandidate(requirement, candidate)).filter((candidate) => {
    const key = `${modelOf(candidate)}|${candidate.source || candidate.sourceName || ""}|${candidate.unitPrice ?? ""}`.toUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const order = (candidate) => [
    candidate.requestedModel ? 0 : 1,
    (candidate.source || candidate.sourceName) === "company_price_list" ? 0 : 1,
    Number(candidate.unitPrice) > 0 ? 0 : 1,
    -(candidate.specCoverage ?? candidate.keywordScore / 100),
    candidate.compatibilityStatus === "compatible" ? 0 : 1,
    candidate.specUnknown,
    Number(candidate.unitPrice) * (candidate.unitsNeeded || 1) || Infinity,
  ];
  const compare = (left, right) => {
    const a = order(left);
    const b = order(right);
    const index = a.findIndex((value, position) => value !== b[position]);
    return index < 0 ? 0 : a[index] - b[index];
  };
  const nearest = (left, right) => left.specUnmet - right.specUnmet || right.specMet - left.specMet || (Number(left.unitPrice) || Infinity) - (Number(right.unitPrice) || Infinity);
  return {
    selectable: assessed.filter((candidate) => candidate.selectable).sort(compare),
    rejected: assessed.filter((candidate) => !candidate.selectable && modelOf(candidate)).sort(nearest),
  };
}

// 앱이 직접 확인한 호환 결과를 우선한다. AI가 "호환"이라고 해도 앱이 확인하지 못한 항목이 있으면 검토로 남긴다.
export function mergeCompatibility(requirement, item) {
  const local = evaluateCandidateCompatibility(requirement, item, requirement.compatibilityContext || {});
  const aiStatus = item.compatibilityStatus || "review";
  const nothingToCheck = local.compatibilityStatus === "review" && local.compatibilityNotes.every((note) => note.includes("선행 부품 규격 확인 필요"));
  const compatibilityStatus = local.compatibilityStatus === "incompatible" || aiStatus === "incompatible" ? "incompatible"
    : local.compatibilityStatus === "compatible" || (nothingToCheck && aiStatus === "compatible") ? "compatible" : "review";
  return { ...local, compatibilityStatus, compatibilityNotes: [...new Set([...(item.compatibilityNotes || []), ...local.compatibilityNotes])] };
}
