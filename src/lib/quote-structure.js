const wholeSystemPattern = /전산기자재\s*전체|컴퓨터\s*본체\s*(?:사양)?\s*\d*$|데스크[탑톱]\s*컴퓨터\s*본체|완제품\s*(?:PC|컴퓨터)|본체\s*전체/i;
const nonPricePattern = /입찰|보증서|사업자|등기부|인감|위임장|자격|대금\s*지급|공고\s*전체/i;
// "ASUS 4U GPU Server ESC8000-E12"처럼 랙마운트 서버 섀시/베어본을 가리키는 문장은
// "GPU"라는 단어가 있어도 그래픽카드가 아니라 섀시(CASE)로 분류해야 한다.
const bareboneChassisPattern = /\b\d+U\s+(?:GPU\s+)?SERVER\b|바베본|베어본|BAREBONE/i;

export function isBareboneChassisText(value) {
  return bareboneChassisPattern.test(String(value || ""));
}

export function inferredSpecificationGroup(item = {}) {
  if (item.specificationGroup) return String(item.specificationGroup).trim();
  const text = `${item.category || ""} ${item.condition || item.requirement || ""}`;
  const match = text.match(/(?:데스크탑\s*컴퓨터\s*)?(?:본체\s*)?사양\s*([0-9]+)/i);
  return match ? `본체사양 ${match[1]}` : null;
}

export function isWholeSystemItem(item = {}) {
  if (item.priceRole === "complete_system") return true;
  return wholeSystemPattern.test(String(item.category || "").trim());
}

export function isCompleteProductSearchItem(item = {}) {
  return item.priceRole === "complete_system" && item.productSearchMode === "complete_product";
}

export function isPriceableRequirement(item = {}) {
  if (isCompleteProductSearchItem(item)) return Boolean(String(item.condition || item.requirement || "").trim());
  if (["complete_system", "non_price"].includes(item.priceRole)) return false;
  if (isWholeSystemItem(item)) return false;
  if (!item.priceRole && nonPricePattern.test(String(item.category || ""))) return false;
  return Boolean(String(item.condition || item.requirement || "").trim());
}

const categoryMappings = [
  ["서버 랙", /^(?:표준\s*)?서버\s*랙(?!\s*마운트)|^랙\s*캐비닛/i], ["수냉 시스템", /^수냉 시스템$/], ["네트워크", /^네트워크(?:\s*(?:카드|어댑터))?$|^NIC$/i],
  ["CPU 쿨러", /CPU.*쿨러|COOLER|CPU\s*냉각/i], ["MAINBOARD", /메인보드|MAINBOARD|MOTHERBOARD/i],
  ["CPU", /CPU(?!.*쿨러)|프로세서/i], ["M.2", /M\.2|NVME|SSD/i],
  ["HDD", /HDD|하드디스크/i], ["POWER", /파워|POWER|PSU|전원\s*공급/i],
  ["VGA", /그래픽|VGA|GPU|RTX|RADEON/i], ["RAM", /메모리|\bRAM\b|DDR[45]/i],
  ["CASE", /케이스|CASE/i], ["운영체제(O/S)", /운영체제|WINDOWS|O\/S/i],
  ["K/B(OEM)", /키보드|K\/B/i], ["마우스패드", /마우스패드/i],
  ["MOUSE(OEM)", /마우스|MOUSE/i], ["모니터", /모니터|MONITOR/i],
];

export function canonicalComponentCategory(item = {}) {
  if (isCompleteProductSearchItem(item)) return ({
    laptop:"노트북 완제품",
    server:"서버 완제품",
    workstation:"워크스테이션 완제품",
    monitor:"모니터 완제품",
    desktop:"데스크톱 완제품",
  })[item.completeProductType] || "완제품";
  const categoryText = String(item.category || "");
  const text = `${categoryText} ${item.requirement || item.condition || ""}`;
  const byCategoryText = categoryMappings.find(([, pattern]) => pattern.test(categoryText))?.[0];
  // 보조 스토리지는 SSD라고 적혀 있지 않으면 용량 기준의 HDD로 조사한다.
  if (!byCategoryText && /^(?:보조|추가|데이터)\s*(?:스토리지|저장)/.test(categoryText)) return /SSD|NVME/i.test(text) ? "M.2" : "HDD";
  if (byCategoryText) {
    // "GPU"라는 단어만 보고 VGA로 잘못 분류된 경우에 한해, 랙마운트 서버 섀시/베어본 문구가 있으면 CASE로 바로잡는다.
    // MAINBOARD/CPU 쿨러/POWER처럼 이미 명확한 카테고리는 "베어본 포함" 같은 문구가 본문에 있어도 그대로 둔다.
    if (byCategoryText === "VGA" && bareboneChassisPattern.test(text)) return "CASE";
    return byCategoryText;
  }
  if (bareboneChassisPattern.test(text)) return "CASE";
  return categoryMappings.find(([, pattern]) => pattern.test(text))?.[0]
    || item.category || "기타";
}

function mode(values) {
  const counts = new Map();
  for (const value of values.filter((value) => Number(value) > 0)) counts.set(Number(value), (counts.get(Number(value)) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] || null;
}

export function buildQuoteGroups(configuration = []) {
  const usable = configuration.filter((item) => (!isWholeSystemItem(item) || isCompleteProductSearchItem(item)) && item.priceRole !== "non_price");
  const explicitGroups = usable.map(inferredSpecificationGroup).filter(Boolean);
  const fallbackGroup = explicitGroups.length ? "공통 품목" : "본체사양 1";
  const grouped = new Map();
  for (const item of usable) {
    const groupName = inferredSpecificationGroup(item) || fallbackGroup;
    if (!grouped.has(groupName)) grouped.set(groupName, []);
    grouped.get(groupName).push(item);
  }
  return [...grouped.entries()].map(([name, items]) => {
    const systemQuantity = mode([
      ...items.map((item) => item.systemQuantity),
      ...items.filter((item) => !item.unitQuantity || Number(item.unitQuantity) === 1).map((item) => item.quantity),
    ]);
    return {
      name,
      systemQuantity,
      items: items.map((item) => ({
        ...item,
        category: canonicalComponentCategory(item),
        unitQuantity: Number(item.unitQuantity) > 0
          ? Number(item.unitQuantity)
          : systemQuantity && Number(item.quantity) > 0 && Number(item.quantity) % systemQuantity === 0
            ? Number(item.quantity) / systemQuantity
            : null,
      })),
    };
  }).sort((a, b) => {
    const rank = (name) => /^본체사양\s*\d+/i.test(name) ? 0 : name === "공통 품목" ? 2 : 1;
    return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, "ko", { numeric: true });
  });
}
