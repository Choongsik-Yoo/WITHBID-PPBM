import { coreModelKeywords } from "./pricing.js";
import { canonicalComponentCategory, inferredSpecificationGroup, isBareboneChassisText } from "./quote-structure.js";
import { shoppingQueries } from "./spec-match.js";

const HARDWARE_CATEGORIES = new Set(["CASE", "MAINBOARD", "CPU", "CPU 쿨러", "RAM", "M.2", "HDD", "POWER", "VGA"]);
const ESSENTIAL_BOM_CATEGORIES = ["CASE", "MAINBOARD", "CPU", "CPU 쿨러", "RAM", "M.2", "POWER"];

const PRODUCT_NUMBERS = /\d\s*(?:코어|CORE|GB|TB|GHZ|T?FLOPS)/i;
const FREE_LINUX = /LINUX|리눅스|UBUNTU|우분투|ROCKY|DEBIAN/i;
const PAID_OS = /WINDOWS|윈도우|RED\s*HAT|레드햇|RHEL|SUSE|구독|SUBSCRIPTION/i;

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function unique(values) {
  return [...new Set(values.map(clean).filter(Boolean))];
}

function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function explicitProductPattern(category) {
  return ({
    CPU: /\b(?:XEON|EPYC|RYZEN|CORE\s+ULTRA)\b[^\n,.;]{0,45}\b\d{3,5}[A-Z]?\b/i,
    VGA: /\b(?:RTX|RADEON|A\d{2,4}|L\d{2,4})\s*(?:PRO\s*)?\d{3,5}\b/i,
    RAM: /\b(?:DDR[345]|PC[345]-\d{4,5}|RDIMM|ECC)\b/i,
    "M.2": /\b(?:NVME|M\.2|U\.2|SSD)\b/i,
    HDD: /\b(?:HDD|SAS|SATA)\b/i,
    POWER: /\b\d{3,4}\s*W\b|80\s*PLUS|TITANIUM|REDUNDANT/i,
    CASE: /\b\d+U\b|RACK\s*MOUNT|랙\s*마운트|섀시|CHASSIS/i,
    MAINBOARD: /\b(?:LGA\s*\d{3,4}|SP[356]|WRX\d+|메인보드|MOTHERBOARD)\b/i,
    "CPU 쿨러": /\b(?:CPU\s*쿨러|COOLER|COOLING|냉각)\b/i,
  })[category] || /$^/;
}

function semanticClassification(requirement) {
  const originalCategory = canonicalComponentCategory(requirement);
  const text = clean(`${requirement.category || ""} ${requirement.condition || ""} ${requirement.evidence || ""}`);
  const hasOriginalProduct = explicitProductPattern(originalCategory).test(text);
  const explicitlyPricedService = /\d[\d,]*\s*원|별도\s*비용|서비스\s*단가|견적\s*항목/i.test(text);
  // 보증 조건과 무료 소프트웨어 설치는 납품 조건이며 구매할 상품이 아니다.
  if (/^(?:무상\s*)?(?:보증|하자|유지보수|A\/?S)/i.test(clean(requirement.category)) && !explicitlyPricedService) return { category:"보증 조건", priceRole:"non_price" };
  const condition = clean(requirement.condition);
  if (/CUDA|CUDNN|PYTORCH|TENSORFLOW|DOCKER|드라이버/i.test(condition) && /설치/.test(condition) && !PRODUCT_NUMBERS.test(condition) && !explicitlyPricedService) return { category:"소프트웨어 설치 조건", priceRole:"non_price" };
  const osOnly = /\b(?:UBUNTU|WINDOWS|LINUX|RED\s*HAT|ROCKY\s*LINUX)\b|운영체제/i.test(text)
    && !/\b(?:RTX|RADEON)\s*(?:PRO\s*)?\d{3,5}\b/i.test(text);
  if (osOnly && !hasOriginalProduct) return { category:"운영체제(O/S)", priceRole:"software" };

  const complianceOnly = /(?:검수|검증|시험|테스트|성능\s*확인|결과\s*보고|보고서|매뉴얼|교육|사용법|하자|유지보수|기술지원|연동|설치\s*완료|구축\s*완료|초기\s*설정|환경\s*실사|납품\s*및\s*시스템\s*구축|증명서|인증서|확인신고|입증|시험성적서)/i.test(text)
    && !hasOriginalProduct && !explicitlyPricedService;
  if (complianceOnly) return { category:"검수·이행 조건", priceRole:"non_price" };

  const purposeOnly = /(?:연구개발|활용\s*목적|납품하여야|구축\s*목적)/i.test(text)
    && /(?:서버|워크스테이션|컴퓨터|PC)\s*\d*\s*(?:식|대)?/i.test(text)
    && !hasOriginalProduct;
  if (purposeOnly) return { category:requirement.category || "완제품 시스템", priceRole:"complete_system" };
  return { category:originalCategory, priceRole:requirement.priceRole };
}

function specifiedModel(requirement) {
  if (clean(requirement.specifiedModel)) return clean(requirement.specifiedModel);
  const modelConstraint = (requirement.constraints || []).find((item) => clean(item.field).toLowerCase() === "model" && clean(item.value));
  if (modelConstraint) return clean(modelConstraint.value);
  const category = canonicalComponentCategory(requirement);
  const text = clean(`${requirement.condition || ""} ${requirement.evidence || ""}`);
  const patterns = ({
    CPU: [
      /\b(?:INTEL\s+)?XEON(?:\s+(?:PLATINUM|GOLD|SILVER|BRONZE|W|D|E))?\s+\d{4,5}[A-Z]?\b/i,
      /\b(?:AMD\s+)?EPYC(?:\s+\w+){0,2}\s+\d{4,5}[A-Z]*\b/i,
      /\b(?:INTEL\s+)?CORE\s+ULTRA\s+[3579]\s+(?:프로세서\s+)?\d{3}[A-Z]?\b/i,
      /(?:(?:INTEL|인텔)\s*)?(?:(?:CORE|코어)\s*)?\bI[3579]\s*-\s*\d{4,5}[A-Z]{0,2}\b/i,
      /\b(?:AMD\s+)?RYZEN\s+(?:THREADRIPPER\s+PRO\s+)?[3579]\s+\d{4,5}[A-Z]*\b/i,
    ],
    VGA: [
      /\b(?:NVIDIA\s+)?(?:GEFORCE\s+)?RTX\s+PRO\s+\d{4,5}(?:\s+BLACKWELL)?(?:\s+SERVER\s+EDITION)?(?:\s+D\d)?(?:\s+\d+\s*GB)?\b/i,
      /\b(?:NVIDIA\s+)?RTX\s+A\d{3,4}(?:\s+\d+\s*GB)?\b/i,
      /\b(?:NVIDIA\s+)?(?:GEFORCE\s+)?RTX\s+\d{4}(?:\s+[A-Z0-9-]+){0,4}(?:\s+\d+\s*GB)?\b/i,
    ],
    "운영체제(O/S)": [
      /\bUBUNTU(?:\s+LINUX)?(?:\s+\d+(?:\.\d+)?)?(?:\s+LTS)?\b/i,
      /\bWINDOWS(?:\s+SERVER)?(?:\s+\d{2,4})?(?:\s+PRO)?\b/i,
      /\b(?:RED\s*HAT|ROCKY\s*LINUX)(?:\s+\d+(?:\.\d+)?)?\b/i,
    ],
  })[category] || [];
  return patterns.map((pattern) => text.match(pattern)?.[0]).find(Boolean)?.replace(/\s+/g, " ").trim() || null;
}

function storageCapacityPairs(requirement) {
  const category = canonicalComponentCategory(requirement);
  if (!new Set(["M.2", "HDD"]).has(category)) return [];
  const text = clean(requirement.condition || requirement.evidence);
  const pairs = [];
  const pattern = /\b(\d+(?:\.\d+)?)\s*(TB|GB)\b\s*(?:용량)?\s*(\d+(?:\.\d+)?)\s*(?:개|EA|대)/gi;
  for (const match of text.matchAll(pattern)) {
    const capacity = `${match[1]}${match[2].toUpperCase()}`;
    const count = positive(match[3]);
    if (count && !pairs.some((item) => item.capacity === capacity)) pairs.push({ capacity, count });
  }
  return pairs.length >= 2 ? pairs : [];
}

function storageBaseText(requirement) {
  const text = clean(requirement.condition || "");
  const interfaceName = text.match(/\b(?:NVME\s*)?(?:U\.2|M\.2)|\bSAS\b|\bSATA\b/i)?.[0] || "";
  const driveType = /\bHDD\b/i.test(text) ? "HDD" : "SSD";
  const qualifiers = unique([
    /ENTERPRISE|엔터프라이즈/i.test(text) ? "엔터프라이즈" : "",
    /DATACENTER|데이터센터/i.test(text) ? "데이터센터용" : "",
    /PCIE\s*(?:GEN\s*)?[345](?:\.0)?/i.exec(text)?.[0] || "",
  ]);
  return clean([interfaceName, driveType, ...qualifiers].join(" "));
}

function splitCompoundStorage(requirement) {
  const pairs = storageCapacityPairs(requirement);
  if (!pairs.length) return [requirement];
  const base = storageBaseText(requirement);
  const existingConstraints = requirement.constraints || [];
  return pairs.map((pair, index) => {
    const systemQuantity = positive(requirement.systemQuantity);
    const constraints = existingConstraints.filter((item) => !/(?:용량|capacity|storage)/i.test(item.field || ""));
    constraints.push({ field:"저장용량", operator:">=", value:pair.capacity.replace(/(?:TB|GB)$/i, ""), unit:pair.capacity.match(/TB|GB/i)?.[0].toUpperCase() || null });
    const condition = clean(`${base} ${pair.capacity}`);
    const originalSearchKeywords = (requirement.searchKeywords || []).filter((keyword) => {
      const capacities = String(keyword).match(/\d+(?:\.\d+)?\s*(?:TB|GB)/gi) || [];
      return !capacities.length || capacities.some((value) => value.replace(/\s+/g, "").toUpperCase() === pair.capacity);
    });
    return {
      ...requirement,
      id:`${requirement.id || "REQ-STORAGE"}-${index + 1}`,
      condition,
      quantity:systemQuantity ? systemQuantity * pair.count : pair.count,
      unitQuantity:pair.count,
      constraints,
      searchKeywords:unique([...originalSearchKeywords, ...coreModelKeywords(condition), pair.capacity]),
      compoundSourceId:requirement.id || null,
      refinementNote:`복합 저장장치 요구에서 ${pair.capacity} ${pair.count}개를 독립 견적행으로 분리`,
    };
  });
}

function splitKeyboardAndMouse(requirement) {
  const text = clean(`${requirement.condition || ""} ${requirement.evidence || ""}`);
  if (!/키보드|KEYBOARD|K\/B/i.test(text) || !/(?:마우스|MOUSE)(?!\s*PAD|\s*패드)/i.test(text)) return [requirement];
  const interfaceLabel = /무선|WIRELESS|BLUETOOTH|블루투스/i.test(text) ? "무선" : /USB/i.test(text) ? "USB 유선" : /유선/i.test(text) ? "유선" : "";
  const build = (category, label, suffix) => ({
    ...requirement,
    id:`${requirement.id || "REQ-PERIPHERAL"}-${suffix}`,
    category,
    condition:clean(`${interfaceLabel} ${label} ${/포함|제공/i.test(text) ? "포함" : ""}`),
    searchKeywords:unique([...(requirement.searchKeywords || []), interfaceLabel, label]),
    refinementNote:`키보드·마우스 복합 요구를 ${label} 독립 구매행으로 분리`,
  });
  return [build("K/B(OEM)", "키보드", "KB"), build("MOUSE(OEM)", "마우스", "MOUSE")];
}

function searchProfile(requirement) {
  const category = canonicalComponentCategory(requirement);
  const exactModel = specifiedModel(requirement);
  const constraintText = (requirement.constraints || []).map((item) => `${item.value || ""}${item.unit || ""}`).join(" ");
  const requiredKeywords = unique([
    ...coreModelKeywords(`${requirement.condition || ""} ${constraintText}`),
    ...(requirement.searchKeywords || []),
  ]).slice(0, 14);
  const compatibilityKeywords = unique([
    ...(/서버|SERVER/i.test(requirement.condition || "") ? ["서버용"] : []),
    ...(/랙\s*마운트|RACK\s*MOUNT/i.test(requirement.condition || "") ? ["랙마운트"] : []),
  ]);
  const queries = unique([
    exactModel,
    ...shoppingQueries(requirement),
    `${category} ${requiredKeywords.slice(0, 7).join(" ")}`,
    `${category} ${compatibilityKeywords.join(" ")} ${requiredKeywords.slice(0, 5).join(" ")}`,
  ]);
  return { productType:category, exactModel, requiredKeywords, compatibilityKeywords, queries };
}

function selectionLabel(requirement) {
  const exact = specifiedModel(requirement);
  if (exact) return exact;
  const category = canonicalComponentCategory(requirement);
  const core = coreModelKeywords(requirement.condition || "");
  const profile = searchProfile(requirement);
  const summary = (core.length ? core : profile.requiredKeywords).slice(0, 6).join(" · ");
  return summary ? `${category} 규격 후보 (${summary})` : `${category} 호환 모델 확인 필요`;
}

export function refreshSearchFields(requirement) {
  return { searchProfile:searchProfile(requirement), selectionLabel:selectionLabel(requirement) };
}

// 배포판이 무료인 Linux는 라이선스 비용이 없다.
function freeOperatingSystem(requirement) {
  if (canonicalComponentCategory(requirement) !== "운영체제(O/S)" || !FREE_LINUX.test(requirement.condition || "") || PAID_OS.test(`${requirement.condition || ""} ${requirement.evidence || ""}`)) return {};
  return { bundledUnitPrice:0, bundledModel:specifiedModel(requirement) || "Linux (무료 배포판, 예: Ubuntu LTS)", bundledStatus:"무료 배포판 · 라이선스 0원, 설치 작업은 납품 조건" };
}

export function refineExtractedRequirements(extraction = {}) {
  const refined = [];
  for (const raw of extraction.requirements || []) {
    const classification = semanticClassification(raw);
    const requirement = { ...raw, ...classification };
    for (const peripheral of splitKeyboardAndMouse(requirement)) {
      for (const split of splitCompoundStorage(peripheral)) {
        const model = specifiedModel(split);
        refined.push({
          ...split,
          specifiedModel:model,
          searchProfile:searchProfile(split),
          selectionLabel:selectionLabel(split),
          ...freeOperatingSystem(split),
        });
      }
    }
  }
  return { ...extraction, requirements:refined };
}

function groupSystemQuantity(items) {
  const quantities = items.map((item) => positive(item.systemQuantity)).filter(Boolean);
  return quantities.sort((left, right) => quantities.filter((value) => value === right).length - quantities.filter((value) => value === left).length)[0] || null;
}

function extractWattConstraint(item) {
  if (!item) return null;
  const constraint = (item.constraints || []).find((value) => /전력|TDP|와트|소비전력|열설계/i.test(value.field || "") && /W/i.test(value.unit || value.value || ""));
  if (constraint) return `${constraint.value}${constraint.unit || "W"}`;
  const match = String(item.condition || "").match(/\b(\d{2,4})\s*W\b/i);
  return match ? `${match[1]}W` : null;
}

function equipmentProfile(group, items) {
  const text = clean(`${group || ""} ${items.map((item) => `${item.category || ""} ${item.condition || ""}`).join(" ")}`);
  if (/워크스테이션|WORKSTATION/i.test(text)) return "workstation";
  if (/서버|SERVER|랙\s*마운트|RACK\s*MOUNT/i.test(text)) return "server";
  return "desktop";
}

function derivedCondition(category, items, group) {
  const get = (wanted) => items.find((item) => !["complete_system", "non_price"].includes(item.priceRole) && canonicalComponentCategory(item) === wanted);
  const cpu = get("CPU");
  const ram = get("RAM");
  const vga = get("VGA");
  const board = get("MAINBOARD");
  const profile = equipmentProfile(group, items);
  const systemLabel = profile === "server" ? "서버" : profile === "workstation" ? "워크스테이션" : "조립 PC";
  const ramKeywords = (ram?.searchProfile?.requiredKeywords || coreModelKeywords(ram?.condition || "")).slice(0, 5).join(" ");
  if (category === "MAINBOARD") return clean(`${systemLabel}용 메인보드, CPU ${cpu?.specifiedModel || cpu?.condition || "요구 CPU"}의 소켓·세대·BIOS 호환, ${ramKeywords ? `${ramKeywords} 메모리 지원,` : ""} ${vga?.unitQuantity ? `GPU ${vga.unitQuantity}개 장착 지원` : "필요한 확장슬롯 지원"}`);
  if (category === "CPU 쿨러") return clean(`${systemLabel}용 CPU 쿨러, CPU ${cpu?.specifiedModel || cpu?.condition || "요구 CPU"}의 소켓·최대 소비전력 호환, 메모리 및 케이스 간섭 없음`);
  if (category === "CASE") {
    if (profile === "server") return clean(`서버 섀시, ${board?.condition ? `메인보드 ${board.condition} 장착,` : "메인보드 폼팩터 호환,"} ${vga?.unitQuantity ? `GPU ${vga.unitQuantity}개 장착 지원` : "GPU 장착 지원"}, 쿨러·전원공급장치·저장장치 장착 가능`);
    return clean(`TOWER형 케이스, ATX·E-ATX 메인보드 장착 지원, ${board?.condition ? `선정 메인보드 장착 가능,` : ""} ${vga?.unitQuantity ? `GPU ${vga.unitQuantity}개 길이·두께 수용,` : "GPU 장착 공간 확보,"} CPU 쿨러·전원공급장치·저장장치 장착 가능`);
  }
  if (category === "POWER") {
    const cpuWatt = extractWattConstraint(cpu);
    const vgaWatt = extractWattConstraint(vga);
    const cpuLabel = cpu?.specifiedModel || cpu?.condition || "요구 CPU";
    const vgaLabel = vga?.specifiedModel || vga?.condition || "GPU";
    const wattageNote = (cpuWatt || vgaWatt)
      ? `(CPU ${cpuWatt || "TDP 확인 필요"} + GPU ${vgaWatt || "TDP 확인 필요"} 기준 소비전력 계산 후 충분한 정격 출력 선정)`
      : "(W수 미명시 — CPU·GPU 등 구성품 소비전력을 조사해 계산 후 충분한 정격 출력 선정)";
    return clean(`전원공급장치, CPU ${cpuLabel} 및 VGA ${vgaLabel} 구성의 최대 소비전력 합계에 25~30% 여유 적용, 정격 출력·효율등급·CPU/GPU 보조전원 충족 ${wattageNote}`);
  }
  if (category === "RAM") return clean(`${systemLabel}용 메모리, CPU ${cpu?.specifiedModel || cpu?.condition || "요구 CPU"} 및 메인보드의 DDR 세대·ECC·DIMM 규격·속도·슬롯 호환`);
  if (category === "M.2") return `${systemLabel}용 기본 SSD, 선정 메인보드의 M.2/U.2/SATA 인터페이스·PCIe 세대·장착 규격 호환`;
  return `${category} 호환 구성품`;
}

function derivedUnitQuantity(category, items) {
  if (category !== "CPU 쿨러") return 1;
  const cpu = items.find((item) => item.priceRole === "component" && canonicalComponentCategory(item) === "CPU");
  return positive(cpu?.unitQuantity) || 1;
}

const BUNDLED_BY_BAREBONE = new Set(["MAINBOARD", "CPU 쿨러", "POWER"]);

function findBareboneCase(items) {
  return items.find((item) =>
    !["complete_system", "non_price"].includes(item.priceRole)
    && canonicalComponentCategory(item) === "CASE"
    && isBareboneChassisText(`${item.condition || ""} ${item.evidence || ""}`));
}

export function completeCompatibilityRequirements(extraction = {}) {
  const requirements = [...(extraction.requirements || [])];
  const groups = new Map();
  for (const item of requirements) {
    const group = inferredSpecificationGroup(item) || item.specificationGroup || "공통 품목";
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(item);
  }
  const added = [];
  for (const [group, items] of groups) {
    if (items.some((item) => item.productSearchMode === "complete_product")) continue;
    const categories = new Set(items.filter((item) => !["complete_system", "non_price"].includes(item.priceRole) && HARDWARE_CATEGORIES.has(canonicalComponentCategory(item))).map(canonicalComponentCategory));
    const hardwareCount = categories.size;
    const groupIdentity = clean(`${group} ${extraction.title || ""}`);
    const isComputerIdentity = /본체|컴퓨터|PC|데스크[탑톱]|워크스테이션|서버|COMPUTER|DESKTOP|WORKSTATION|SERVER/i.test(groupIdentity);
    const isComposableComputer = categories.has("CPU") && (hardwareCount >= 3 || (isComputerIdentity && hardwareCount >= 2));
    if (!isComposableComputer) continue;
    const systemQuantity = groupSystemQuantity(items);
    // ASUS ESC8000 같은 GPU 서버 베어본은 메인보드·CPU 쿨러·전원공급장치가 섀시에 이미 포함되어 있다.
    // 이런 경우 그 부품들을 별도 구매 품목처럼 가격 조사하면 베어본 가격과 중복 계상된다.
    const bareboneCase = findBareboneCase(items);
    const bareboneLabel = bareboneCase && clean(bareboneCase.specifiedModel || bareboneCase.selectionLabel || bareboneCase.condition || "");
    for (const category of ESSENTIAL_BOM_CATEGORIES.filter((value) => !categories.has(value))) {
      const bundledIntoBarebone = Boolean(bareboneLabel) && BUNDLED_BY_BAREBONE.has(category);
      const condition = bundledIntoBarebone
        ? clean(`${category} (${bareboneLabel} 베어본에 포함되어 별도 구매 불필요)`)
        : derivedCondition(category, items, group);
      const unitQuantity = derivedUnitQuantity(category, items);
      const requirement = {
        id:`DERIVED-${String(added.length + 1).padStart(3, "0")}`,
        category,
        condition,
        quantity:systemQuantity ? systemQuantity * unitQuantity : null,
        evidence: bundledIntoBarebone
          ? `${bareboneCase.evidence || bareboneCase.condition || ""} — 베어본에 포함되어 별도 구매 불필요`
          : "규격서 직접 명시 없음 — 명시 부품의 호환 구성에 필요한 보완 항목",
        evidenceBlockIds:[],
        evidenceLocations:[],
        specificationGroup:group === "공통 품목" ? null : group,
        unitQuantity,
        systemQuantity,
        priceRole:"component",
        constraints:[],
        searchKeywords:unique(coreModelKeywords(condition)),
        confidence:0.5,
        evidenceStatus:"derived",
        evidenceScore:0,
        verificationStatus:"derived",
        priceSearchAllowed: !bundledIntoBarebone,
        derivedFromCompatibility:true,
        refinementNote: bundledIntoBarebone
          ? "베어본 섀시에 이미 포함된 구성 요소로 판단해 가격 조사 없이 0원(중복 계상 방지)으로 처리"
          : "전체 부품 구성 누락을 막기 위해 명시 부품 호환성 기준으로 생성",
        ...(bundledIntoBarebone ? { bundledUnitPrice:0 } : {}),
      };
      requirement.specifiedModel = bundledIntoBarebone ? null : specifiedModel(requirement);
      requirement.searchProfile = searchProfile(requirement);
      requirement.selectionLabel = bundledIntoBarebone
        ? clean(`${bareboneLabel} 내장 ${category} — 베어본 포함`)
        : selectionLabel(requirement);
      requirements.push(requirement);
      items.push(requirement);
      added.push(requirement);
      categories.add(category);
    }
  }
  return {
    ...extraction,
    requirements,
    requirementRefinement:{
      ...(extraction.requirementRefinement || {}),
      derivedCompatibilityRequirementCount:added.length,
      derivedRequirementIds:added.map((item) => item.id),
    },
  };
}
