import { canonicalComponentCategory, inferredSpecificationGroup } from "./quote-structure.js";
import { largestFormFactor, supportedMemoryTypes, supportedSockets } from "./spec-match.js";

export const COMPONENT_RESEARCH_ORDER = Object.freeze([
  "CPU",
  "MAINBOARD",
  "CPU 쿨러",
  "RAM",
  "M.2",
  "HDD",
  "VGA",
  "POWER",
  "CASE",
  "운영체제(O/S)",
  "그 외",
]);

export function pricingGroupName(item = {}) {
  return inferredSpecificationGroup(item) || item.specificationGroup || "공통 품목";
}

export function componentResearchRank(item = {}) {
  const category = canonicalComponentCategory(item);
  const rank = COMPONENT_RESEARCH_ORDER.indexOf(category);
  return rank >= 0 ? rank : COMPONENT_RESEARCH_ORDER.length - 1;
}

export function sortRequirementsForPricing(requirements = []) {
  const groupRanks = new Map();
  requirements.forEach((item) => {
    const group = pricingGroupName(item);
    if (!groupRanks.has(group)) groupRanks.set(group, groupRanks.size);
  });
  return requirements
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const groupDifference = groupRanks.get(pricingGroupName(left.item)) - groupRanks.get(pricingGroupName(right.item));
      return groupDifference || componentResearchRank(left.item) - componentResearchRank(right.item) || left.index - right.index;
    })
    .map(({ item }) => item);
}

function candidateText(candidate = {}) {
  return [
    candidate.model,
    candidate.matchedModel,
    candidate.specification,
    candidate.status,
  ].filter(Boolean).join(" ");
}

function requirementText(requirement = {}) {
  return [
    requirement.condition,
    requirement.requirement,
    requirement.specification,
    ...(requirement.constraints || []).map((item) => `${item.field || ""} ${item.operator || ""} ${item.value || ""}${item.unit || ""}`),
  ].filter(Boolean).join(" ");
}

function normalizedSocket(value) {
  const text = String(value || "").toUpperCase().replace(/[()]/g, " ");
  const lga = text.match(/\bLGA\s*[- ]?(\d{3,4})\b/);
  if (lga) return `LGA${lga[1]}`;
  const amd = text.match(/\b(S?TR5|TRX40|WRX80|AM[345]|SP[356])\b/i);
  return amd ? amd[1].toUpperCase().replace(/^TR5$/, "STR5") : null;
}

function memoryType(value) {
  // CPU처럼 DDR4와 DDR5를 모두 지원하면 하나로 단정하지 않는다.
  const types = supportedMemoryTypes(value);
  return types.size === 1 ? [...types][0] : null;
}

function formFactor(value) {
  const text = String(value || "").toUpperCase().replace(/_/g, "-");
  if (/\b(?:E-?ATX|EXTENDED\s*ATX)\b/.test(text)) return "E-ATX";
  if (/\b(?:M-?ATX|MICRO\s*ATX)\b/.test(text)) return "M-ATX";
  if (/\b(?:MINI-?ITX|M-?ITX)\b/.test(text)) return "MINI-ITX";
  if (/\bATX\b/.test(text)) return "ATX";
  return null;
}

function powerCapacity(value) {
  const values = [...String(value || "").toUpperCase().matchAll(/\b(\d{3,4})\s*W\b/g)].map((match) => Number(match[1]));
  return values.length ? Math.max(...values) : null;
}

function recommendedPower(value) {
  const text = String(value || "").toUpperCase();
  const values = [...text.matchAll(/(?:권장|RECOMMENDED|정격)[^0-9]{0,24}(\d{3,4})\s*W\b/g)].map((match) => Number(match[1]));
  return values.length ? Math.max(...values) : null;
}

function maximumPower(value) {
  const values = [...String(value || "").toUpperCase().matchAll(/\b(\d{2,4})\s*W\b/g)].map((match) => Number(match[1]));
  return values.length ? Math.max(...values) : null;
}

function memoryEcc(value) {
  const text = String(value || "").toUpperCase();
  if (/NON[- ]?ECC|비\s*ECC/.test(text)) return "NON-ECC";
  if (/\bECC\b/.test(text)) return "ECC";
  return null;
}

function dimmRegistration(value) {
  const text = String(value || "").toUpperCase();
  if (/\b(?:RDIMM|REGISTERED|REG\.?\s*DIMM|REG)\b/.test(text)) return "RDIMM";
  if (/\b(?:UDIMM|UNBUFFERED)\b/.test(text)) return "UDIMM";
  return null;
}

function storageInterface(value) {
  const text = String(value || "").toUpperCase();
  if (/\bM\.2\s*\/\s*U\.2|\bU\.2\s*\/\s*(?:M\.2|SATA)/.test(text)) return null;
  if (/\bU\.2\b/.test(text)) return "U.2";
  if (/\bM\.2\b/.test(text) && /\bNVME\b/.test(text)) return "M.2 NVME";
  if (/\bNVME\b/.test(text)) return "NVME";
  if (/\bSAS\b/.test(text)) return "SAS";
  if (/\bSATA\b/.test(text)) return "SATA";
  return null;
}

function efficiencyGrade(value) {
  const text = String(value || "").toUpperCase();
  return ["TITANIUM", "PLATINUM", "GOLD", "SILVER", "BRONZE"].find((grade) => text.includes(grade)) || null;
}

function efficiencyRank(value) {
  return ({ BRONZE:1, SILVER:2, GOLD:3, PLATINUM:4, TITANIUM:5 })[value] || 0;
}

function millimeters(value, labels) {
  const text = String(value || "").toUpperCase();
  for (const label of labels) {
    const match = text.match(new RegExp(`${label}[^0-9]{0,24}(\\d{2,4})\\s*MM`, "i"));
    if (match) return Number(match[1]);
  }
  return null;
}

function gpuLength(value) {
  return millimeters(value, ["GPU(?:\\s*길이)?", "VGA(?:\\s*길이)?", "GRAPHICS(?:\\s*CARD)?", "그래픽카드(?:\\s*길이)?"]);
}

function coolerHeight(value) {
  return millimeters(value, ["CPU\\s*COOLER", "COOLER(?:\\s*HEIGHT)?", "쿨러(?:\\s*높이)?"]);
}

function caseGpuClearance(value) {
  return millimeters(value, ["GPU(?:\\s*장착|\\s*지원|\\s*최대)?", "VGA(?:\\s*장착|\\s*지원|\\s*최대)?", "그래픽카드(?:\\s*장착|\\s*지원|\\s*최대)?"]);
}

function caseCoolerClearance(value) {
  return millimeters(value, ["CPU\\s*쿨러(?:\\s*장착|\\s*지원|\\s*최대|\\s*높이)?", "COOLER(?:\\s*CLEARANCE|\\s*HEIGHT)?"]);
}

function caseSupports(caseFactor, boardFactor) {
  const supported = {
    "E-ATX": new Set(["E-ATX", "ATX", "M-ATX", "MINI-ITX"]),
    ATX: new Set(["ATX", "M-ATX", "MINI-ITX"]),
    "M-ATX": new Set(["M-ATX", "MINI-ITX"]),
    "MINI-ITX": new Set(["MINI-ITX"]),
  };
  return supported[caseFactor]?.has(boardFactor) ?? true;
}

export function buildCompatibilityContext(selectedParts = [], specificationGroup = "공통 품목") {
  const parts = selectedParts.map((part) => {
    const category = canonicalComponentCategory(part.requirement || part);
    const text = candidateText(part);
    return {
      category,
      model: part.model || part.matchedModel || null,
      specification: part.specification || null,
      unitQuantity: Number(part.unitsNeeded || part.requirement?.unitQuantity) || 1,
      socket: normalizedSocket(text),
      memoryType: memoryType(text),
      formFactor: category === "MAINBOARD" ? formFactor(text) : null,
      powerCapacityW: category === "POWER" ? powerCapacity(text) : null,
      recommendedPowerW: category === "VGA" ? recommendedPower(text) : null,
      maximumPowerW: ["CPU", "VGA"].includes(category) ? maximumPower(text) : null,
      memoryEcc: ["MAINBOARD", "RAM"].includes(category) ? memoryEcc(text) : null,
      dimmRegistration: ["MAINBOARD", "RAM"].includes(category) ? dimmRegistration(text) : null,
      storageInterface: category === "MAINBOARD" || category === "M.2" || category === "HDD" ? storageInterface(text) : null,
      gpuLengthMm: category === "VGA" ? gpuLength(text) : null,
      coolerHeightMm: category === "CPU 쿨러" ? coolerHeight(text) : null,
    };
  });
  const cpu = parts.find((part) => part.category === "CPU");
  const mainboard = parts.find((part) => part.category === "MAINBOARD");
  const vga = parts.find((part) => part.category === "VGA");
  const cpuSocket = cpu?.socket || null;
  const mainboardSocket = mainboard?.socket || null;
  const selectedMemoryType = mainboard?.memoryType || cpu?.memoryType || null;
  const mainboardFormFactor = mainboard?.formFactor || null;
  const minimumPowerW = vga?.recommendedPowerW || null;
  const cpuMaximumPowerW = cpu?.maximumPowerW || null;
  // 그래픽카드가 여러 장이면 권장 출력 한 장분이 아니라 장수만큼의 소비전력으로 계산한다.
  const gpuCount = vga?.unitQuantity || 1;
  const gpuMaximumPowerW = vga?.maximumPowerW ? vga.maximumPowerW * gpuCount : null;
  const estimatedMinimumPowerW = (gpuCount === 1 && minimumPowerW) || (cpuMaximumPowerW || gpuMaximumPowerW ? Math.ceil(((cpuMaximumPowerW || 0) + (gpuMaximumPowerW || 0) + 150) * 1.25 / 50) * 50 : null);
  const summary = [
    cpuSocket ? `CPU 소켓 ${cpuSocket}` : null,
    mainboardSocket ? `메인보드 소켓 ${mainboardSocket}` : null,
    selectedMemoryType ? `메모리 ${selectedMemoryType}` : null,
    mainboardFormFactor ? `메인보드 크기 ${mainboardFormFactor}` : null,
    estimatedMinimumPowerW ? `필요 정격 파워 ${estimatedMinimumPowerW}W 이상` : null,
  ].filter(Boolean).join(" · ");
  return {
    specificationGroup,
    cpuSocket,
    mainboardSocket,
    memoryType:selectedMemoryType,
    memoryEcc:mainboard?.memoryEcc || null,
    dimmRegistration:mainboard?.dimmRegistration || null,
    mainboardFormFactor,
    minimumPowerW:estimatedMinimumPowerW,
    gpuLengthMm:vga?.gpuLengthMm || null,
    coolerHeightMm:parts.find((part) => part.category === "CPU 쿨러")?.coolerHeightMm || null,
    selectedParts:parts,
    summary:summary || "선행 선택 부품 없음",
  };
}

export function evaluateCandidateCompatibility(requirement = {}, candidate = {}, context = {}) {
  const category = canonicalComponentCategory(requirement);
  const text = candidateText(candidate);
  const required = requirementText(requirement);
  const notes = [];
  let checked = 0;
  let incompatible = false;
  const compare = (label, expected, actual) => {
    if (!expected) return;
    checked += 1;
    if (!actual) notes.push(`${label} 확인 필요 (${expected})`);
    else if (expected !== actual) {
      incompatible = true;
      notes.push(`${label} 불일치 (${expected} ≠ ${actual})`);
    } else notes.push(`${label} 일치 (${expected})`);
  };

  if (category === "MAINBOARD") compare("CPU 소켓", context.cpuSocket, normalizedSocket(text));
  if (category === "CPU 쿨러") {
    // 쿨러는 여러 소켓을 지원하므로 지원 목록에 필요한 소켓이 있는지 본다.
    const expectedSocket = context.mainboardSocket || context.cpuSocket;
    const sockets = supportedSockets(text);
    compare("CPU 소켓", expectedSocket, sockets.has(expectedSocket) ? expectedSocket : [...sockets].join("/") || null);
  }
  if (category === "RAM") compare("메모리 규격", context.memoryType, memoryType(text));
  if (category === "RAM" && /\bECC\b/i.test(required)) compare("ECC 지원", "ECC", memoryEcc(text));
  if (category === "RAM" && /\b(?:RDIMM|REGISTERED|REG\.?\s*DIMM)\b/i.test(required)) compare("메모리 모듈", "RDIMM", dimmRegistration(text));
  if (["M.2", "HDD"].includes(category)) {
    const expectedInterface = storageInterface(required);
    const actualInterface = storageInterface(text);
    const sameNvme = expectedInterface === "NVME" && ["M.2 NVME", "U.2"].includes(actualInterface) || expectedInterface === "M.2 NVME" && actualInterface === "NVME";
    if (expectedInterface) compare("저장장치 인터페이스", expectedInterface, sameNvme ? expectedInterface : actualInterface);
  }
  if (category === "POWER" && context.minimumPowerW) {
    checked += 1;
    const watts = powerCapacity(text);
    if (!watts) notes.push(`정격 출력 확인 필요 (${context.minimumPowerW}W 이상)`);
    else if (watts < context.minimumPowerW) {
      incompatible = true;
      notes.push(`정격 출력 부족 (${watts}W < ${context.minimumPowerW}W)`);
    } else notes.push(`정격 출력 충족 (${watts}W)`);
  }
  if (category === "POWER") {
    const expectedGrade = efficiencyGrade(required);
    if (expectedGrade) {
      checked += 1;
      const actualGrade = efficiencyGrade(text);
      if (!actualGrade) notes.push(`전원 효율등급 확인 필요 (${expectedGrade} 이상)`);
      else if (efficiencyRank(actualGrade) < efficiencyRank(expectedGrade)) { incompatible = true; notes.push(`전원 효율등급 부족 (${actualGrade} < ${expectedGrade})`); }
      else notes.push(`전원 효율등급 충족 (${actualGrade})`);
    }
  }
  if (category === "CASE") {
    const requiredFactor = largestFormFactor(required);
    if (requiredFactor) {
      checked += 1;
      const candidateFactor = largestFormFactor(text);
      if (!candidateFactor) notes.push(`필수 메인보드 장착 규격 확인 필요 (${requiredFactor})`);
      else if (!caseSupports(candidateFactor, requiredFactor)) { incompatible = true; notes.push(`필수 케이스 규격 불충족 (${candidateFactor}에 ${requiredFactor} 장착 불가)`); }
      else notes.push(`필수 케이스 규격 충족 (${candidateFactor})`);
    }
  }
  if (category === "CASE" && context.mainboardFormFactor) {
    checked += 1;
    const candidateFactor = largestFormFactor(text);
    if (!candidateFactor) notes.push(`메인보드 장착 규격 확인 필요 (${context.mainboardFormFactor})`);
    else if (!caseSupports(candidateFactor, context.mainboardFormFactor)) {
      incompatible = true;
      notes.push(`케이스 규격 불일치 (${candidateFactor}에 ${context.mainboardFormFactor} 장착 불가)`);
    } else notes.push(`메인보드 장착 규격 충족 (${candidateFactor})`);
  }
  if (category === "CASE" && context.gpuLengthMm) {
    checked += 1;
    const clearance = caseGpuClearance(text);
    if (!clearance) notes.push(`그래픽카드 장착 길이 확인 필요 (${context.gpuLengthMm}mm 이상)`);
    else if (clearance < context.gpuLengthMm) { incompatible = true; notes.push(`그래픽카드 장착 공간 부족 (${clearance}mm < ${context.gpuLengthMm}mm)`); }
    else notes.push(`그래픽카드 장착 길이 충족 (${clearance}mm)`);
  }
  if (category === "CASE" && context.coolerHeightMm) {
    checked += 1;
    const clearance = caseCoolerClearance(text);
    if (!clearance) notes.push(`CPU 쿨러 높이 확인 필요 (${context.coolerHeightMm}mm 이상)`);
    else if (clearance < context.coolerHeightMm) { incompatible = true; notes.push(`CPU 쿨러 장착 높이 부족 (${clearance}mm < ${context.coolerHeightMm}mm)`); }
    else notes.push(`CPU 쿨러 장착 높이 충족 (${clearance}mm)`);
  }

  if (incompatible) return { compatibilityStatus:"incompatible", compatibilityScore:-1000, compatibilityNotes:notes };
  if (checked && notes.some((note) => note.includes("확인 필요"))) return { compatibilityStatus:"review", compatibilityScore:0, compatibilityNotes:notes };
  if (checked) return { compatibilityStatus:"compatible", compatibilityScore:30, compatibilityNotes:notes };
  if (["MAINBOARD", "CPU 쿨러", "RAM", "M.2", "HDD", "VGA", "POWER", "CASE", "운영체제(O/S)"].includes(category)) {
    return { compatibilityStatus:"review", compatibilityScore:0, compatibilityNotes:[`${category} 호환성 판정에 필요한 선행 부품 규격 확인 필요`] };
  }
  return { compatibilityStatus:"compatible", compatibilityScore:0, compatibilityNotes:[`${category} 선행 호환성 조건 없음`] };
}
