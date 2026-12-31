// 요구사양을 모두 채운 완제품이 없을 때, 담당자가 하듯 부품별 견적으로 바꾼다.
// 맞춤 제작이 필요한 항목은 비슷한 상품으로 채우지 않고 "제조사 견적 필요"로 남긴다.
import { canonicalComponentCategory } from "./quote-structure.js";
import { completeCompatibilityRequirements, refreshSearchFields } from "./requirement-refinement.js";

const clean = (value) => String(value || "").replace(/\s+/g, " ").trim();
const unique = (values) => [...new Set(values.filter(Boolean))];
const FALLBACK_TYPES = new Set(["server", "workstation", "desktop"]);
const SINGLE_UNIT = new Set(["CPU", "MAINBOARD", "CPU 쿨러", "RAM", "M.2", "HDD", "POWER", "CASE", "운영체제(O/S)", "네트워크"]);
const COOLING = /냉각|수냉|수랭|LIQUID|COOLING/i;
const PRODUCT_NUMBERS = /\d\s*(?:코어|CORE|스레드|GB|TB|GHZ|MHZ|T?FLOPS|W\b)/i;
const LIQUID_GPU = /(?:GPU|그래픽)[^/]{0,40}(?:액체\s*냉각|수냉|수랭|LIQUID|DLC)/i;

function mergeInto(target, item) {
  target.condition = unique([target.condition, item.condition]).join(" / ");
  target.evidence = unique([target.evidence, item.evidence]).join(" / ");
  target.evidenceBlockIds = unique([...(target.evidenceBlockIds || []), ...(item.evidenceBlockIds || [])]);
  target.evidenceLocations = unique([...(target.evidenceLocations || []), ...(item.evidenceLocations || [])]);
  target.constraints = [...(target.constraints || []), ...(item.constraints || [])];
}

function statedCount(text) {
  return Number(clean(text).match(/(?:^|[^0-9.])(\d{1,2})\s*(?:장|개|EA)(?![가-힣]*\s*슬롯)/i)?.[1]) || null;
}

export function canFallBackToComponents(extraction = {}, completeRequirement = {}) {
  if (completeRequirement.specifiedModel || !FALLBACK_TYPES.has(completeRequirement.completeProductType)) return false;
  const parts = extraction.requirements.filter((item) => item.completeProductRequirementId === completeRequirement.id && item.priceRole !== "complete_system");
  const categories = new Set(parts.map(canonicalComponentCategory));
  return categories.has("CPU") && ["MAINBOARD", "RAM", "VGA", "M.2", "HDD", "POWER"].filter((category) => categories.has(category)).length >= 2;
}

export function fallBackToComponents(extraction, completeRequirement) {
  const mine = (item) => item.completeProductRequirementId === completeRequirement.id && !["complete_system", "non_price", "service"].includes(item.priceRole);
  const original = extraction.requirements.filter(mine);
  const everything = original.map((item) => `${item.condition} ${item.evidence}`).join(" / ");
  const parts = [];
  const cooling = [];
  const casters = [];
  for (const source of original) {
    const item = { ...source, constraints: [...(source.constraints || [])] };
    delete item.includedInCompleteProduct;
    delete item.completeProductRequirementId;
    const category = canonicalComponentCategory(item);
    if (/캐스터|바퀴/.test(item.category || "")) { casters.push(item); continue; }
    if (["CPU", "VGA", "CPU 쿨러"].includes(category) && COOLING.test(item.condition) && !PRODUCT_NUMBERS.test(item.condition)) { cooling.push(item); continue; }
    // 새 모델이나 수치 없이 덧붙은 문장은 같은 부품의 조건으로 합친다.
    const host = parts.find((part) => canonicalComponentCategory(part) === category);
    if (host && category === "VGA" && !item.specifiedModel && !PRODUCT_NUMBERS.test(item.condition)) { mergeInto(host, item); continue; }
    parts.push(item);
  }
  if (cooling.length) {
    const cooler = { ...cooling[0], category: "CPU 쿨러" };
    cooling.slice(1).forEach((item) => mergeInto(cooler, item));
    if (LIQUID_GPU.test(everything)) {
      cooler.category = "수냉 시스템";
      cooler.unitQuantity = 1;
      cooler.quoteRequestReason = "CPU와 GPU를 함께 식히는 맞춤 수냉 구성은 쇼핑몰 단품으로 판매되지 않아 제작사 견적이 필요합니다.";
    }
    parts.push(cooler);
  } else if (LIQUID_GPU.test(everything)) {
    parts.push({ ...parts[0], id: `${completeRequirement.id}-COOLING`, category: "수냉 시스템", condition: "CPU와 GPU 액체냉각", constraints: [], specifiedModel: null, unitQuantity: 1, quoteRequestReason: "CPU와 GPU를 함께 식히는 맞춤 수냉 구성은 쇼핑몰 단품으로 판매되지 않아 제작사 견적이 필요합니다." });
  }
  for (const item of parts) {
    const category = canonicalComponentCategory(item);
    item.systemQuantity = item.systemQuantity || completeRequirement.systemQuantity;
    if (category === "VGA") item.unitQuantity = Math.max(Number(item.unitQuantity) || 0, statedCount(item.condition) || 0) || null;
    else if (!item.unitQuantity && SINGLE_UNIT.has(category)) item.unitQuantity = 1;
    item.quantity = item.systemQuantity && item.unitQuantity ? item.systemQuantity * item.unitQuantity : null;
    item.priceSearchAllowed = item.verificationStatus !== "conflict" && !item.quoteRequestReason && item.bundledUnitPrice == null;
    Object.assign(item, refreshSearchFields(item));
  }
  const note = "요구사양을 모두 채운 완제품을 찾지 못해 부품별 견적으로 바꿨습니다. 조립 호환과 제조사 보증은 따로 확인해야 합니다.";
  const requirements = extraction.requirements.filter((item) => !mine(item) && item.id !== completeRequirement.id);
  const completed = completeCompatibilityRequirements({ ...extraction, requirements: [...requirements, ...parts] });
  const chassis = completed.requirements.find((item) => item.specificationGroup === completeRequirement.specificationGroup && canonicalComponentCategory(item) === "CASE");
  if (chassis && casters.length) chassis.condition = clean(`${chassis.condition}, ${casters.map((item) => item.condition).join(", ")}`);
  // 수냉 시스템이 CPU 냉각을 맡으므로 CPU 쿨러를 따로 넣지 않는다.
  const integrated = parts.some((item) => item.category === "수냉 시스템");
  const known = new Set(requirements.map((item) => item.id));
  const finalRequirements = completed.requirements.filter((item) => !(integrated && item.derivedFromCompatibility && item.specificationGroup === completeRequirement.specificationGroup && canonicalComponentCategory(item) === "CPU 쿨러"));
  return {
    extraction: {
      ...completed,
      requirements: finalRequirements,
      uncertainties: unique([...(extraction.uncertainties || []), `${completeRequirement.specificationGroup}: ${note}`]),
      completeProductStrategy: (extraction.completeProductStrategy || []).map((item) => item.requirementId === completeRequirement.id ? { ...item, fallback: "components" } : item),
    },
    added: finalRequirements.filter((item) => !known.has(item.id)),
  };
}
