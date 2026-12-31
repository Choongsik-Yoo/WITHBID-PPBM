// 규격서의 요구 수치와 상품의 실제 수치를 항목별로 비교한다.
// 결과는 met(충족) / unmet(미달) / unknown(상품 정보에서 확인 불가) 세 가지이며, 미달이 하나라도 있으면 선정하지 않는다.
import { canonicalComponentCategory } from "./quote-structure.js";

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const EFFICIENCY = [["STANDARD", /스탠다드|스탠더드|80\s*PLUS\s*(?:STANDARD|WHITE|230V)/], ["BRONZE", /BRONZE|브론즈/], ["SILVER", /SILVER|실버/], ["GOLD", /GOLD|골드/], ["PLATINUM", /PLATINUM|플래티넘|플레티넘/], ["TITANIUM", /TITANIUM|티타늄/]];
const TOWERS = [["슬림", /슬림|SLIM|\bLP\b/], ["미니타워", /미니\s*타워|MINI\s*TOWER/], ["미들타워", /미들\s*타워|(?:MID|MIDDLE)\s*TOWER/], ["빅타워", /빅\s*타워|(?:BIG|FULL)\s*TOWER|풀\s*타워/]];
const FORM_FACTORS = [["MINI-ITX", /(?:MINI|M)-?\s?ITX/], ["M-ATX", /(?:^|[^A-Z])(?:M-?ATX|MICRO\s*-?ATX|MATX)/], ["ATX", /(?:^|[^A-Z-])ATX/], ["E-ATX", /E-?ATX|EXTENDED\s*ATX/]];
const AMD_CHIPSETS = new Set(["A520", "B550", "X570", "A620", "B650", "X670", "B840", "B850", "X870"]);

function normalize(value) {
  return clean(value).toUpperCase().replace(/윈도우즈?/g, "WINDOWS").replace(/라이젠/g, "RYZEN").replace(/울트라/g, "ULTRA").replace(/제온/g, "XEON").replace(/에픽/g, "EPYC").replace(/스레드리퍼|쓰레드리퍼/g, "THREADRIPPER").replace(/지포스/g, "GEFORCE ").replace(/라데온/g, "RADEON ").replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
}

function isFlexible(text) {
  return /이상|동급|동등|상당|상회|또는/.test(text);
}

// 최소 조건이 기본이다. 숫자 바로 뒤에 "이하/미만"이 있으면 최대 조건으로 읽는다.
function operatorAfter(text, end) {
  const match = String(text).slice(end, end + 10).match(/이상|초과|이하|미만|이내/);
  return match && /이하|미만|이내/.test(match[0]) ? "<=" : ">=";
}

function numberMatch(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return null;
  const value = Number(match.slice(1).find((item) => item != null));
  return Number.isFinite(value) ? { value, operator: operatorAfter(text, match.index + match[0].length) } : null;
}

function rankIn(list, text) {
  let rank = -1;
  list.forEach(([, pattern], index) => { if (pattern.test(text)) rank = index; });
  return rank;
}

export function supportedSockets(value) {
  const text = normalize(value);
  const sockets = new Set();
  for (const match of text.matchAll(/(?:LGA|소켓)\s*-?\s*(\d{3,4}(?:\s*[/,·|]\s*(?:LGA\s*-?\s*)?\d{3,4}(?!\d|\s*(?:W|MM|RPM|GB)))*)/g)) {
    for (const number of match[1].match(/\d{3,4}/g)) sockets.add(`LGA${number}`);
  }
  for (const match of text.matchAll(/(?:^|[^A-Z0-9])(STR5|TR5|TRX40|WRX80|AM[345]|SP[356])(?![A-Z0-9])/g)) sockets.add(match[1].replace(/^TR5$/, "STR5"));
  return sockets;
}

export function supportedMemoryTypes(value) {
  return new Set(normalize(value).match(/DDR[345]/g) || []);
}

export function largestFormFactor(value) {
  const rank = rankIn(FORM_FACTORS, normalize(value));
  return rank < 0 ? null : FORM_FACTORS[rank][0];
}

export function parseCpu(value) {
  const text = normalize(value);
  let match = text.match(/(?:^|[^A-Z0-9])ULTRA\s*([3579])\b[-\s]*(?:프로세서|PROCESSOR)?\s*(?:\(?(?:시리즈|SERIES)\s*\d\)?)?\s*(\d{3})?([A-Z]{0,2})/);
  if (match) return { family: "ULTRA", tier: Number(match[1]), number: match[2] ? Number(match[2]) : null, suffix: match[2] ? match[3] : "", generation: match[2] ? Number(match[2][0]) : null };
  match = text.match(/RYZEN\s*([3579])(?!\d)[-\s]*(?:PRO\s*)?(?:\d{1,2}\s*세대)?[-\s]*(?:(\d{4,5})([A-Z][A-Z0-9]{0,3})?)?/);
  if (match) return { family: "RYZEN", tier: Number(match[1]), number: match[2] ? Number(match[2]) : null, suffix: match[3] || "", generation: match[2] ? Number(match[2][0]) : null };
  match = text.match(/(?:^|[^A-Z0-9])I\s?([3579])(?![0-9])[-\s]*(?:(\d{1,2})\s*세대)?[-\s]*(?:(\d{4,5})([A-Z]{0,3}))?/);
  if (match) {
    const number = match[3] ? Number(match[3]) : null;
    const generation = number ? Math.floor(number / 1000) : Number(match[2] || text.match(/(\d{1,2})\s*세대/)?.[1]) || null;
    return { family: "CORE_I", tier: Number(match[1]), number, suffix: match[4] || "", generation };
  }
  match = text.match(/(XEON|EPYC|THREADRIPPER)[A-Z0-9가-힣\s-]{0,16}?\s((?:W\d-?)?\d{4,5}[A-Z]{0,2})(?![0-9])/);
  if (match) return { family: match[1], tier: null, number: match[2], suffix: "", generation: null };
  return null;
}

function cpuLabel(cpu) {
  if (!cpu) return null;
  const family = { ULTRA: "코어 울트라", RYZEN: "라이젠", CORE_I: "코어 i" }[cpu.family] || `${cpu.family} `;
  return clean(`${family}${cpu.tier ?? ""}${cpu.number ? ` ${cpu.number}${cpu.suffix}` : cpu.generation ? ` ${cpu.generation}세대` : ""}`);
}

function compareCpu(required, actual, flexible) {
  if (!actual) return ["unknown", ""];
  if (required.family !== actual.family) return flexible ? ["unknown", "제품군이 달라 동급 이상인지 성능 확인 필요"] : ["unmet", "제품군 다름"];
  if (required.tier == null) return required.number === actual.number ? ["met", ""] : flexible ? ["unknown", "동급 이상인지 성능 확인 필요"] : ["unmet", "모델 다름"];
  if (required.number == null) {
    if (actual.tier < required.tier) return ["unmet", "등급 낮음"];
    if (required.generation && actual.generation == null) return ["unknown", "세대 확인 필요"];
    if (required.generation && actual.generation < required.generation) return ["unmet", "세대 낮음"];
    return ["met", ""];
  }
  if (actual.number == null) return ["unknown", "정확한 모델번호 확인 필요"];
  if (required.number === actual.number) {
    if (/F/.test(actual.suffix) && !/F/.test(required.suffix)) return ["unknown", "내장그래픽이 없는 F 모델, 허용 여부 확인 필요"];
    if (/K|X/.test(required.suffix) && !/K|X/.test(actual.suffix)) return ["unmet", "하위 모델"];
    return ["met", ""];
  }
  if (!flexible) return ["unmet", "모델 다름"];
  if (actual.tier >= required.tier && actual.generation >= required.generation && (actual.tier > required.tier || actual.number > required.number)) return ["met", "상위 모델"];
  if (actual.tier <= required.tier && actual.generation <= required.generation) return ["unmet", "하위 모델"];
  return ["unknown", "동급 이상인지 성능 확인 필요"];
}

export function parseGpu(value) {
  const text = normalize(value);
  let match = text.match(/RTX\s*(?:PRO\s*(\d{4})|A(\d{3,4}))/);
  if (match) return { family: match[1] ? "RTX PRO" : "RTX A", number: Number(match[1] || match[2]), variant: "" };
  match = text.match(/(RTX|GTX)\s*(\d{4})\s*(TI)?\s*(SUPER)?/);
  if (match) return { family: match[1], number: Number(match[2]), variant: clean(`${match[3] || ""} ${match[4] || ""}`) };
  match = text.match(/(?:^|[^A-Z])RX\s*(\d{4})\s*(XTX|XT|GRE)?/);
  if (match) return { family: "RX", number: Number(match[1]), variant: match[2] || "" };
  return null;
}

function compareGpu(required, actual, flexible) {
  if (!actual) return ["unknown", ""];
  if (required.family === actual.family && required.number === actual.number && required.variant === actual.variant) return ["met", ""];
  if (!flexible) return ["unmet", "모델 다름"];
  if (required.family !== actual.family || /PRO|A$/.test(required.family)) return ["unknown", "동급 이상인지 성능 확인 필요"];
  const grade = (gpu) => (gpu.number % 100) + ({ TI: 5, SUPER: 3, "TI SUPER": 7, XT: 5, XTX: 8, GRE: 2 }[gpu.variant] || 0);
  const generation = (gpu) => Math.floor(gpu.number / 100);
  if (generation(actual) >= generation(required) && grade(actual) >= grade(required)) return ["met", "상위 모델"];
  if (generation(actual) <= generation(required) && grade(actual) <= grade(required)) return ["unmet", "하위 모델"];
  return ["unknown", "동급 이상인지 성능 확인 필요"];
}

function parseChipset(value) {
  const match = normalize(value).match(/(?:^|[^A-Z0-9])([ABHQWXZ])(\d{3})(?!\d)/);
  if (!match) return null;
  const name = `${match[1]}${match[2]}`;
  return { name, vendor: AMD_CHIPSETS.has(name) ? "AMD" : "INTEL", series: Number(match[2][0]), rank: name === "H610" || name === "H810" ? 1 : { A: 1, B: 2, Q: 3, H: 3, X: 4, Z: 4, W: 5 }[match[1]] };
}

function compareChipset(required, actual, flexible) {
  if (!actual) return ["unknown", ""];
  if (required.name === actual.name) return ["met", ""];
  if (required.vendor !== actual.vendor) return ["unmet", "제조사 계열 다름"];
  if (actual.series <= required.series && actual.rank < required.rank) return ["unmet", "하위 칩셋"];
  // 인텔 600·700 시리즈(LGA1700)와 AMD 600·800 시리즈(AM5)는 소켓이 같아 상위 칩셋을 비교할 수 있다.
  const samePlatform = required.series === actual.series || (required.vendor === "INTEL" ? [6, 7] : [6, 8]).every((series) => [required.series, actual.series].includes(series));
  if (flexible && samePlatform && actual.series >= required.series && actual.rank >= required.rank) return ["met", "상위 칩셋"];
  return flexible ? ["unknown", "동급 이상인지 확인 필요"] : ["unmet", "칩셋 다름"];
}

// 1TB와 1024GB, 2TB와 2048GB는 같은 표기 용량으로 본다. 500GB와 512GB는 다른 용량이다.
function capacityGb(text, pattern = /(\d+(?:\.\d+)?)\s*(TB|GB)(?!\s*\/|P|W)/) {
  const match = pattern.exec(text);
  if (!match) return null;
  let value = Number(match[1]) * (match[2] === "TB" ? 1000 : 1);
  if (value >= 1024 && value % 1024 === 0) value = value / 1024 * 1000;
  return { value, operator: operatorAfter(text, match.index + match[0].length), label: `${match[1]}${match[2]}` };
}

function memoryCapacity(text) {
  const kit = text.match(/(\d{1,3})\s*GB?\s*[X×*]\s*(\d{1,2})(?!\d|\s*GB)/) || null;
  const reversed = kit ? null : text.match(/(?:^|[^0-9])(\d{1,2})\s*[X×*]\s*(\d{1,3})\s*GB/);
  if (kit || reversed) {
    const module = Number(kit ? kit[1] : reversed[2]);
    const count = Number(kit ? kit[2] : reversed[1]);
    if (count > 1) return { module, count, total: module * count, operator: ">=" };
  }
  const single = capacityGb(text, /(\d{1,4})\s*(GB)(?!\s*\/|P)/);
  return single ? { module: single.value, count: 1, total: single.value, operator: single.operator } : null;
}

function memorySpeed(text) {
  const match = text.match(/DDR[345]\s*-?\s*(\d{4,5})(?!\d)/) || text.match(/(\d{4,5})\s*(?:MHZ|MT\/?S)/) || text.match(/PC[345]-?\s*(\d{5})/);
  if (!match) return null;
  const value = Number(match[1]);
  return { value: value > 10000 ? value / 8 : value, operator: ">=" };
}

function check(name, required, actual, result) {
  const [status, note = ""] = result;
  return { name, required: clean(required), actual: actual == null || actual === "" ? null : clean(actual), status, note, core: true };
}

function numeric(name, required, actual, unit, { equalNear = 0 } = {}) {
  if (!required) return [];
  const label = `${required.label || `${required.value}${unit}`} ${required.operator === "<=" ? "이하" : "이상"}`;
  if (!actual) return [check(name, label, null, ["unknown"])];
  const satisfied = required.operator === "<=" ? actual.value <= required.value : actual.value >= required.value;
  const near = !satisfied && equalNear && Math.abs(actual.value - required.value) <= equalNear;
  return [check(name, label, actual.label || `${actual.value}${unit}`, satisfied ? ["met"] : near ? ["unknown", "표기 규격과 근소한 차이, 원문 기준 확인 필요"] : ["unmet"])];
}

function clocks(text) {
  const values = [...text.matchAll(/(\d(?:\.\d{1,2})?)\s*GHZ/g)].map((match) => ({ value: Number(match[1]), base: /기본|BASE/.test(text.slice(Math.max(0, match.index - 14), match.index)), operator: operatorAfter(text, match.index + match[0].length) }));
  const pick = (list) => list.sort((left, right) => right.value - left.value)[0] || null;
  return { base: pick(values.filter((item) => item.base)), max: pick(values.filter((item) => !item.base)) || null, any: pick([...values]) };
}

function setCheck(name, required, actual) {
  if (!required.size) return [];
  const label = [...required].join("/");
  if (!actual.size) return [check(name, label, null, ["unknown"])];
  return [check(name, label, [...actual].join("/"), [[...required].some((item) => actual.has(item)) ? "met" : "unmet"])];
}

const resolution = (text) => {
  const explicit = text.match(/(\d{4})\s*[X×*]\s*(\d{4}|\d{3})(?!\d)/);
  if (explicit) return { value: Number(explicit[1]) * Number(explicit[2]), label: `${explicit[1]}x${explicit[2]}`, operator: ">=" };
  const named = [["UHD", /UHD|4K/, 3840 * 2160], ["QHD", /QHD/, 2560 * 1440], ["FHD", /FHD|FULL\s*HD/, 1920 * 1080]].find(([, pattern]) => pattern.test(text));
  return named ? { value: named[2], label: named[0], operator: ">=" } : null;
};
const inches = (text) => numberMatch(text, /(\d{2}(?:\.\d{1,2})?)\s*(?:인치|INCH|형|")/);

const isTotal = (text) => /총/.test(text);

// "총 384GB 이상"처럼 합계로 적힌 조건은 같은 상품 여러 개로 채울 수 있다. 필요한 개수를 함께 구한다.
function totalCheck(name, total, actual, unit, counts) {
  const label = `${unit === "GB" && total >= 1000 ? `${total / 1000}TB` : `${total}${unit}`} 이상`;
  if (!actual) return check(name, label, null, ["unknown"]);
  const units = counts.find((count) => actual.size * count >= total);
  if (!units) return check(name, label, `${actual.label} x 최대 ${counts.at(-1)}개`, ["unmet", "최대 개수로도 부족"]);
  return { ...check(name, label, units > 1 ? `${actual.label} x ${units}개` : actual.label, ["met"]), units };
}

function storageCapacity(required, actual) {
  const need = capacityGb(required);
  const have = capacityGb(actual);
  if (need && isTotal(required)) return [totalCheck("총 저장 용량", need.value, have && { size: have.value, label: have.label }, "GB", [1, 2, 3, 4])];
  return numeric("저장 용량", need, have, "GB");
}

// "x16 슬롯에 GPU 2장"의 16을 개수로 읽지 않도록 표기를 붙여 둔다.
const text16 = (text) => text.replace(/[X×]\s*16/g, "X16");

function rackSize(text) {
  const pick = (pattern) => { const value = Number(text.match(pattern)?.slice(1).find(Boolean)); return value ? { value, operator: ">=" } : null; };
  return {
    units: pick(/(\d{1,2})\s*U(?![A-Z])/),
    height: pick(/(?:^|[^A-Z])H\s*[:：]?\s*(\d{3,4})|(?:높이|HEIGHT)[^0-9]{0,8}(\d{3,4})/),
    depth: pick(/(?:^|[^A-Z])D\s*[:：]?\s*(\d{3,4})|(?:깊이|DEPTH)[^0-9]{0,8}(\d{3,4})/),
    width: pick(/(?:^|[^A-Z])W\s*[:：]?\s*(\d{3,4})|(?:폭|너비|WIDTH)[^0-9]{0,8}(\d{3,4})/),
    outlets: pick(/(\d{1,2})\s*구/),
  };
}

const EVALUATORS = {
  "서버 랙"(required, actual) {
    const need = rackSize(required);
    const have = rackSize(actual);
    return [...numeric("랙 유닛", need.units, have.units, "U"), ...numeric("높이", need.height, have.height, "mm", { equalNear: 50 }), ...numeric("깊이", need.depth, have.depth, "mm"), ...numeric("폭", need.width, have.width, "mm"), ...numeric("멀티탭", need.outlets, have.outlets, "구")];
  },
  네트워크(required, actual) {
    const speed = (text) => numberMatch(text, /(\d{1,3})\s*(?:GBE|GBPS|G\b)/);
    const ports = (text) => numberMatch(text, /(?:포트|PORTS?)\s*[:：X×]?\s*(\d)(?!\d)|(\d)\s*(?:개\s*)?(?:포트|PORTS?)/);
    return [...numeric("전송 속도", speed(required), speed(actual), "GbE"), ...numeric("포트 수", ports(required), ports(actual), "개")];
  },
  CPU(required, actual, { flexible }) {
    const checks = [];
    const cpu = parseCpu(required);
    if (cpu) checks.push(check("CPU 모델", `${cpuLabel(cpu)}${flexible ? " 이상" : ""}`, cpuLabel(parseCpu(actual)), compareCpu(cpu, parseCpu(actual), flexible)));
    const cores = (text) => numberMatch(text, /(\d{1,3})\s*(?:물리\s*)?(?:코어|CORES?)(?!\s*I)|코어\s*(?:수)?\s*[:：]?\s*(\d{1,3})(?!\d|\s*세대)/);
    const threads = (text) => numberMatch(text, /(\d{1,3})\s*(?:스레드|쓰레드|THREADS?)|(?:스레드|쓰레드)\s*(?:수)?\s*[:：]?\s*(\d{1,3})(?!\d)/);
    checks.push(...numeric("코어 수", cores(required), cores(actual), "코어"), ...numeric("스레드 수", threads(required), threads(actual), "스레드"));
    const need = clocks(required);
    const have = clocks(actual);
    if (need.base) checks.push(...numeric("기본 클럭", need.base, have.base, "GHz"));
    if (need.max) checks.push(...numeric("최대 클럭", need.max, have.max, "GHz"));
    checks.push(...setCheck("CPU 소켓", supportedSockets(required), supportedSockets(actual)));
    return checks;
  },
  MAINBOARD(required, actual, { flexible }) {
    const checks = [];
    const chipset = parseChipset(required);
    if (chipset) checks.push(check("칩셋", `${chipset.name}${flexible ? " 이상" : ""}`, parseChipset(actual)?.name, compareChipset(chipset, parseChipset(actual), flexible)));
    checks.push(...setCheck("CPU 소켓", supportedSockets(required), supportedSockets(actual)), ...setCheck("메모리 규격", supportedMemoryTypes(required), supportedMemoryTypes(actual)));
    const slots = (text) => numberMatch(text, /(?:DDR[345]|메모리|DIMM|RAM)[^,/|]{0,12}?(\d)\s*(?:개\s*)?(?:슬롯|SLOT)|(?:메모리|DIMM|RAM)\s*(?:슬롯|SLOT)[^,/|\d]{0,8}(\d)(?!\d)/);
    const storage = (text) => numberMatch(text, /M\.2(?:\s*(?:슬롯|SLOT|NVME|SSD))*\s*[:：X×]?\s*(\d)(?!\d)\s*개?/);
    const need = numberMatch(text16(required), /GPU\s*(\d)\s*장|X16[^,/]{0,12}?(\d)\s*개/);
    const have = numberMatch(text16(actual), /X16[^,/]{0,12}?(\d)\s*개|(\d)\s*개[^,/]{0,8}X16|X16\s*슬롯\s*[:：]?\s*(\d)(?!\d)/);
    if (/X16/.test(required)) checks.push(...numeric("PCIe x16 슬롯", need, have, "개"));
    return [...checks, ...numeric("메모리 슬롯", slots(required), slots(actual), "개"), ...numeric("M.2 슬롯", storage(required), storage(actual), "개")];
  },
  "CPU 쿨러"(required, actual) {
    const checks = [...setCheck("지원 소켓", supportedSockets(required), supportedSockets(actual))];
    const tdp = (text) => numberMatch(text, /(?:TDP|열설계|냉각)[^0-9]{0,12}(\d{2,3})\s*W/) || numberMatch(text, /(?:^|[^0-9.])(\d{2,3})\s*W(?![A-Z])/);
    checks.push(...numeric("냉각 성능(TDP)", tdp(required), tdp(actual), "W"));
    const type = (text) => /수랭|수냉|LIQUID|AIO|라디에이터/.test(text) ? "수랭" : /공랭|공냉|AIR/.test(text) ? "공랭" : null;
    if (type(required)) checks.push(check("냉각 방식", type(required), type(actual), [!type(actual) ? "unknown" : type(actual) === type(required) ? "met" : "unmet"]));
    if (type(required) === "수랭") {
      const radiator = (text) => numberMatch(text, /(120|140|240|280|360|420)\s*MM/) || numberMatch(text, /(?:^|[^0-9])(240|280|360|420)(?!\d)/);
      checks.push(...numeric("라디에이터", radiator(required), radiator(actual), "mm"));
    }
    return checks;
  },
  RAM(required, actual, { requirement }) {
    const checks = [...setCheck("메모리 규격", supportedMemoryTypes(required), supportedMemoryTypes(actual))];
    const need = memoryCapacity(required);
    const have = memoryCapacity(actual);
    const unitQuantity = Number(requirement.unitQuantity) || null;
    if (need && isTotal(required)) checks.push(totalCheck("총 용량", need.total, have && { size: have.total, label: `${have.total}GB` }, "GB", [1, 2, 4, 8]));
    else if (need) {
      const perItem = need.count > 1 && unitQuantity !== 1 ? need.module : need.total;
      const label = `${perItem}GB ${need.operator === "<=" ? "이하" : "이상"}`;
      const enough = have && (need.operator === "<=" ? have.total <= perItem : have.total >= perItem);
      const bundle = have?.count > 1 && (unitQuantity ?? need.count) > 1;
      checks.push(check("용량(1개 기준)", label, have && `${have.total}GB${have.count > 1 ? ` (${have.module}GB x ${have.count})` : ""}`, !have ? ["unknown"] : !enough ? ["unmet"] : bundle ? ["unknown", "묶음 상품, 구매 수량 확인 필요"] : ["met"]));
    }
    checks.push(...numeric("동작 속도", memorySpeed(required), memorySpeed(actual), "MHz"));
    const laptop = (text) => /노트북|SO-?\s?DIMM|LAPTOP/.test(text);
    if (laptop(actual) !== laptop(required)) checks.push(check("모듈 형태", laptop(required) ? "노트북용(SO-DIMM)" : "데스크톱·서버용(DIMM)", laptop(actual) ? "노트북용(SO-DIMM)" : null, [laptop(actual) ? "unmet" : "unknown"]));
    return checks;
  },
  "M.2"(required, actual) {
    const checks = storageCapacity(required, actual);
    const pcie = (text) => numberMatch(text, /PCI-?E?\s*(?:GEN\s*)?([345])(?:\.0)?/);
    checks.push(...numeric("PCIe 세대", pcie(required), pcie(actual), "세대"));
    if (/NVME/.test(required) && !/SATA/.test(required)) checks.push(check("인터페이스", "NVMe", /NVME/.test(actual) ? "NVMe" : /SATA/.test(actual) ? "SATA" : null, [/NVME/.test(actual) ? "met" : /SATA/.test(actual) ? "unmet" : "unknown"]));
    const speed = (label) => (text) => numberMatch(text, new RegExp(`${label}[^0-9]{0,14}(\\d{3,5})\\s*MB`));
    return [...checks, ...numeric("읽기 속도", speed("읽기")(required), speed("읽기")(actual), "MB/s"), ...numeric("쓰기 속도", speed("쓰기")(required), speed("쓰기")(actual), "MB/s")];
  },
  HDD(required, actual) {
    const rpm = (text) => numberMatch(text, /(\d{4,5})\s*RPM/);
    return [...storageCapacity(required, actual), ...numeric("회전 속도", rpm(required), rpm(actual), "RPM")];
  },
  POWER(required, actual) {
    const watts = (text) => numberMatch(text, /(?:정격|출력)[^0-9]{0,10}(\d{3,4})\s*W/) || numberMatch(text, /(?:^|[^0-9])(\d{3,4})\s*W/);
    const checks = [...numeric("정격 출력", watts(required), watts(actual), "W")];
    const redundant = (text) => /N\s*\+\s*1|이중화|리던던트|리던던시|REDUNDANT|1\s*\+\s*1/.test(text);
    if (redundant(required)) checks.push(check("이중화 전원", "N+1 지원", redundant(actual) ? "지원" : null, [redundant(actual) ? "met" : "unknown"]));
    const need = rankIn(EFFICIENCY, required);
    const have = rankIn(EFFICIENCY, actual);
    if (need >= 0) checks.push(check("80PLUS 등급", `${EFFICIENCY[need][0]} 이상`, have >= 0 ? EFFICIENCY[have][0] : null, [have < 0 ? "unknown" : have >= need ? "met" : "unmet"]));
    else if (/80\s*PLUS/.test(required)) checks.push(check("80PLUS 인증", "인증 제품", /80\s*PLUS/.test(actual) || have >= 0 ? "인증" : null, [/80\s*PLUS/.test(actual) || have >= 0 ? "met" : "unknown"]));
    return checks;
  },
  VGA(required, actual, { flexible }) {
    const checks = [];
    const gpu = parseGpu(required);
    const label = (item) => item && clean(`${item.family} ${item.number} ${item.variant}`);
    if (gpu) checks.push(check("그래픽 모델", `${label(gpu)}${flexible ? " 이상" : ""}`, label(parseGpu(actual)), compareGpu(gpu, parseGpu(actual), flexible)));
    const memory = (text) => capacityGb(text, /(\d{1,3})\s*(GB)(?!\s*\/|P)/);
    const compute = (text) => numberMatch(text, /(\d{1,4}(?:\.\d+)?)\s*T\s?FLOPS/);
    const pcie = (text) => numberMatch(text, /PCI-?E?\s*(?:GEN\s*)?([345])(?:\.0)?/);
    checks.push(...numeric("그래픽 메모리", memory(required), memory(actual), "GB"), ...numeric("FP32 연산 성능", compute(required), compute(actual), "TFLOPS"), ...numeric("PCIe 세대", pcie(required), pcie(actual), "세대"));
    if (/ECC/.test(required)) checks.push(check("ECC 메모리", "지원", /ECC/.test(actual) ? "지원" : null, [/(?:NON|비)[-\s]*ECC|ECC[^,]{0,6}미지원/.test(actual) ? "unmet" : /ECC/.test(actual) ? "met" : "unknown"]));
    return checks;
  },
  CASE(required, actual) {
    const checks = [];
    const need = rankIn(TOWERS, required);
    const have = rankIn(TOWERS, actual);
    if (need >= 0) checks.push(check("케이스 크기", TOWERS[need][0], have >= 0 ? TOWERS[have][0] : null, [have < 0 ? "unknown" : have === need || (need > 0 && have > need) ? "met" : "unmet"]));
    const board = rankIn(FORM_FACTORS, required);
    const supported = rankIn(FORM_FACTORS, actual);
    if (board >= 0) checks.push(check("메인보드 장착", `${FORM_FACTORS[board][0]} 지원`, supported >= 0 ? `${FORM_FACTORS[supported][0]} 지원` : null, [supported < 0 ? "unknown" : supported >= board ? "met" : "unmet"]));
    return checks;
  },
  "운영체제(O/S)"(required, actual) {
    const checks = [];
    const version = (text) => text.match(/WINDOWS\s*(?:SERVER\s*)?(\d{4}|\d{2})/)?.[1] || null;
    const edition = (text) => /\bPRO(?:FESSIONAL)?\b|프로(?!세)/.test(text) ? "Pro" : /\bHOME\b|홈/.test(text) ? "Home" : null;
    if (version(required)) checks.push(check("Windows 버전", version(required), version(actual), [!version(actual) ? "unknown" : version(actual) === version(required) ? "met" : "unmet"]));
    if (edition(required)) checks.push(check("에디션", edition(required), edition(actual), [!edition(actual) ? "unknown" : edition(actual) === edition(required) ? "met" : "unmet"]));
    return checks;
  },
  모니터(required, actual) {
    const hertz = (text) => numberMatch(text, /(\d{2,3})\s*HZ/);
    return [...numeric("화면 크기", inches(required), inches(actual), "인치", { equalNear: 0.3 }), ...numeric("해상도", resolution(required), resolution(actual), ""), ...numeric("주사율", hertz(required), hertz(actual), "Hz")];
  },
};

// 위 판정기가 이미 다루는 조건은 AI 추출 조건에서 다시 만들지 않는다.
const COVERED_FIELDS = {
  CPU: /모델|MODEL|코어|스레드|쓰레드|클럭|클록|속도|세대|소켓|SOCKET|CORE|THREAD|CLOCK/i,
  MAINBOARD: /칩셋|CHIPSET|소켓|SOCKET|DDR|메모리|M\.2/i,
  "CPU 쿨러": /소켓|SOCKET|TDP|냉각|방식|라디에이터/i,
  RAM: /용량|CAPACITY|속도|클럭|규격|타입|DDR|TYPE|SPEED/i,
  "M.2": /용량|CAPACITY|PCIE|인터페이스|INTERFACE|읽기|쓰기/i,
  HDD: /용량|CAPACITY|RPM|회전/i,
  POWER: /출력|전력|용량|WATT|80\s*PLUS|효율|등급/i,
  VGA: /모델|MODEL|GPU|칩셋|메모리|VRAM|용량|FP32|FLOPS|연산|PCIE|PCI|인터페이스|INTERFACE|ECC|수량/i,
  "서버 랙": /높이|깊이|폭|너비|크기|SIZE|유닛|멀티탭|HEIGHT|DEPTH|WIDTH|42U/i,
  네트워크: /속도|포트|SPEED|PORT/i,
  CASE: /폼팩터|크기|타입|형태|ATX/i,
  "운영체제(O/S)": /모델|MODEL|OS|운영체제|버전|에디션|EDITION/i,
  모니터: /크기|인치|해상도|주사율/i,
};

function constraintText(constraint) {
  const suffix = { ">=": "이상", ">": "이상", "<=": "이하", "<": "이하" }[constraint.operator] || "";
  return `${constraint.field || ""} ${constraint.value ?? ""}${constraint.unit || ""} ${suffix}`;
}

function quantityOf(value, unit) {
  const text = normalize(`${value ?? ""}${unit || ""}`);
  const match = text.match(/(\d+(?:\.\d+)?)\s*([A-Z%가-힣/]*)/);
  if (!match) return null;
  const scale = { TB: ["GB", 1000], GHZ: ["MHZ", 1000], KG: ["G", 1000], CM: ["MM", 10], 년: ["개월", 12] }[match[2]];
  return { value: Number(match[1]) * (scale ? scale[1] : 1), unit: scale ? scale[0] : match[2] };
}

function attributeFor(candidate, name) {
  const key = (value) => normalize(value).replace(/[^0-9A-Z가-힣]/g, "");
  return clean((candidate.attributes || []).find((item) => key(item.name) === key(name))?.value) || null;
}

// 전용 판정기가 없는 조건(USB 개수, 보증기간, 무게 등)은 AI가 상품 페이지에서 읽은 값을 받아 코드가 비교한다.
function evaluateConstraint(constraint, candidate) {
  const name = clean(constraint.field);
  const actual = attributeFor(candidate, name);
  const label = clean(constraint.operator === "exists" ? "지원" : constraintText({ ...constraint, field: "" }));
  const result = (status, note) => ({ ...check(name, label, actual, [status, note]), core: false });
  if (!actual || /확인\s*(?:불가|필요)|미확인|알\s*수\s*없|정보\s*없/.test(actual)) return result("unknown");
  if (constraint.operator === "exists") return result(/미지원|없음|불가|미포함|^(?:NO|FALSE|X)$/i.test(actual) ? "unmet" : "met");
  const need = quantityOf(constraint.value, constraint.unit);
  const have = quantityOf(actual);
  if (need && have && constraint.operator === "==" && need.unit && need.unit === have.unit) return result(need.value === have.value ? "met" : "unmet");
  if (need && have && [">=", ">", "<=", "<"].includes(constraint.operator)) {
    if (need.unit && have.unit && need.unit !== have.unit) return result("unknown", "단위가 달라 확인 필요");
    return result({ ">=": have.value >= need.value, ">": have.value > need.value, "<=": have.value <= need.value, "<": have.value < need.value }[constraint.operator] ? "met" : "unmet");
  }
  const key = (value) => normalize(value).replace(/[^0-9A-Z가-힣]/g, "");
  return result(key(actual).includes(key(constraint.value)) ? "met" : "unknown");
}

const COMPLETE_LINE_CATEGORIES = new Set(["CPU", "VGA", "운영체제(O/S)", "모니터"]);

function requirementParts(requirement) {
  if (requirement.productSearchMode !== "complete_product") return [{ category: canonicalComponentCategory(requirement), text: `${requirement.condition || requirement.requirement || ""}${canonicalComponentCategory(requirement) === "서버 랙" ? ` ${requirement.evidence || ""}` : ""}` }];
  return (requirement.searchProfile?.specificationLines || []).map((line) => {
    const index = line.indexOf(":");
    return { category: line.slice(0, index), text: line.slice(index + 1) };
  }).filter((item) => COMPLETE_LINE_CATEGORIES.has(item.category));
}

export function evaluateSpecifications(requirement = {}, candidate = {}) {
  // 규격서에 없어 앱이 보완한 품목은 설명문의 숫자를 요구조건으로 읽지 않는다. 호환성 검사가 대신 판정한다.
  if (requirement.derivedFromCompatibility) return summarize([]);
  const complete = requirement.productSearchMode === "complete_product";
  const model = candidate.model || candidate.matchedModel || "";
  const actual = normalize([model, candidate.specification, ...(candidate.attributes || []).map((item) => `${item.name}: ${item.value}`)].filter(Boolean).join(", "));
  const constraints = requirement.constraints || [];
  const checks = [];
  for (const part of requirementParts(requirement)) {
    const covered = COVERED_FIELDS[part.category];
    const own = complete ? [] : constraints.filter((item) => covered?.test(`${item.field || ""}`));
    const text = normalize([part.text, ...own.map(constraintText)].join(", "));
    const flexible = isFlexible(`${part.text} ${complete ? "" : requirement.evidence || ""}`) || own.some((item) => [">=", ">"].includes(item.operator) && /모델|MODEL|칩셋|CHIPSET/i.test(item.field || ""));
    checks.push(...(EVALUATORS[part.category]?.(text, actual, { requirement, flexible }) || []));
  }
  const category = canonicalComponentCategory(requirement);
  for (const constraint of constraints) {
    if (!complete && COVERED_FIELDS[category]?.test(constraint.field || "") && checks.length) continue;
    if (complete && /^(?:CPU|VGA|운영체제\(O\/S\))\s+(?:모델|model)/i.test(constraint.field || "")) continue;
    if (constraint.operator === "contains" && clean(constraint.value).length > 40) continue;
    checks.push(evaluateConstraint(constraint, candidate));
  }
  return summarize(checks, complete);
}

function summarize(checks, complete = false) {
  const count = (status, list = checks) => list.filter((item) => item.status === status).length;
  // 완제품은 CPU 하나만 맞아도 통과하지 않도록 모든 조건을 기준으로 확인 비율을 센다.
  const basis = !complete && checks.some((item) => item.core) ? checks.filter((item) => item.core) : checks;
  return {
    specChecks: checks,
    specMet: count("met"),
    specUnmet: count("unmet"),
    specUnknown: count("unknown"),
    specCoverage: basis.length ? count("met", basis) / basis.length : null,
    unitsNeeded: checks.find((item) => item.units)?.units || null,
    specStatus: !checks.length ? "none" : count("unmet") ? "unmet" : count("unknown") ? "review" : "met",
  };
}

export function requiredSpecificationNames(requirement = {}) {
  return evaluateSpecifications(requirement, {}).specChecks.map((item) => ({ name: item.name, required: item.required }));
}

export function describeUnmet(checks = [], status = "unmet") {
  return checks.filter((item) => item.status === status).map((item) => `${item.name} ${item.required} → ${item.actual || "정보 없음"}${item.note ? ` (${item.note})` : ""}`);
}

const NEXT_SIZES = { GB: [8, 16, 32, 64, 128, 256, 500, 512, 1000, 2000, 4000, 8000], W: [500, 600, 700, 750, 800, 850, 1000, 1200, 1600] };
const nextSize = (value, sizes) => sizes.find((item) => item > value) || null;
const storageLabel = (value) => value >= 1000 ? `${value / 1000}TB` : `${value}GB`;

// 사람이 쇼핑몰 검색창에 넣는 것처럼 짧은 검색어를 좁은 것부터 넓은 것 순으로 만든다.
export function shoppingQueries(requirement = {}) {
  if (requirement.derivedFromCompatibility || requirement.productSearchMode === "complete_product") return [];
  const category = canonicalComponentCategory(requirement);
  const text = normalize([requirement.condition, ...(requirement.constraints || []).map(constraintText)].filter(Boolean).join(", "));
  const queries = [];
  const add = (...parts) => { const query = clean(parts.filter(Boolean).join(" ")); if (query && !queries.includes(query)) queries.push(query); };
  const ddr = [...supportedMemoryTypes(text)][0];
  const socket = [...supportedSockets(text)][0];
  if (category === "CPU") {
    const cpu = parseCpu(text);
    if (cpu?.number) add(cpu.family === "CORE_I" ? `i${cpu.tier}-${cpu.number}${cpu.suffix}` : cpuLabel(cpu));
    if (!cpu) add("워크스테이션 CPU", text.match(/(\d{1,3})\s*(?:코어|CORE)/)?.[1] && `${text.match(/(\d{1,3})\s*(?:코어|CORE)/)[1]}코어`);
    if (cpu) add(cpuLabel({ ...cpu, number: null, generation: cpu.family === "CORE_I" ? cpu.generation : null }), cpu.family === "CORE_I" ? "" : "CPU");
  } else if (category === "MAINBOARD") {
    if (parseChipset(text)) add(parseChipset(text).name, ddr, "메인보드"); if (socket) add(socket, ddr, "메인보드"); if (!queries.length) add(/GPU\s*\d\s*장|X16/.test(text) ? "워크스테이션 메인보드" : "메인보드", ddr);
  } else if (category === "CPU 쿨러") {
    const liquid = /수랭|수냉|LIQUID|AIO/.test(text);
    const radiator = text.match(/(240|280|360|420)\s*MM/)?.[1];
    add(liquid ? "수랭 쿨러" : "공랭 쿨러", liquid ? radiator : socket); add("CPU 쿨러", socket);
  } else if (category === "RAM") {
    const need = memoryCapacity(text);
    const speed = memorySpeed(text)?.value;
    // 합계 조건은 시중에서 파는 모듈 하나의 용량으로 나눠 검색한다.
    const modules = isTotal(text) && need ? [128, 96, 64, 48, 32, 16].filter((item) => item * 8 >= need.total && item <= need.total) : [];
    if (modules.length) for (const module of modules.slice(-3).reverse()) add(ddr, `${module}GB`, /RDIMM|REGISTERED|ECC/.test(text) ? "ECC REG" : "");
    const size = !modules.length && need && (need.count > 1 && Number(requirement.unitQuantity) !== 1 ? need.module : need.total);
    const kind = /RDIMM|REGISTERED|ECC/.test(text) ? "서버 ECC" : "";
    if (size) { add(ddr, speed, `${size}GB`, kind); add(ddr, `${size}GB`, kind || "데스크탑 메모리"); }
  } else if (["M.2", "HDD"].includes(category)) {
    const need = capacityGb(text)?.value;
    const kind = category === "HDD" ? "HDD" : /U\.2/.test(text) ? "U.2 NVMe SSD" : /NVME|M\.2/.test(text) ? "M.2 NVMe SSD" : "SSD";
    if (need) { add(kind, storageLabel(need)); const larger = nextSize(need, NEXT_SIZES.GB); if (larger) add(kind, storageLabel(larger)); }
  } else if (category === "POWER") {
    const watts = Number(text.match(/(\d{3,4})\s*W/)?.[1]) || null;
    const grade = { BRONZE: "브론즈", SILVER: "실버", GOLD: "골드", PLATINUM: "플래티넘", TITANIUM: "티타늄" }[EFFICIENCY[rankIn(EFFICIENCY, text)]?.[0]];
    if (/N\s*\+\s*1|이중화|리던던트|REDUNDANT/.test(text)) { add("리던던트 파워", watts && `${watts}W`); add("이중화 전원공급장치"); }
    if (watts) { add("파워", `${watts}W`, grade); const larger = nextSize(watts, NEXT_SIZES.W); if (larger) add("파워", `${larger}W`, grade); add("파워", `${watts}W`); }
  } else if (category === "VGA") {
    const gpu = parseGpu(text);
    const memory = capacityGb(text, /(\d{1,3})\s*(GB)(?!\s*\/|P)/)?.value;
    if (gpu) { add(gpu.family, gpu.number, gpu.variant, memory ? `${memory}GB` : ""); add(gpu.family, gpu.number, gpu.variant); }
    else if (memory) { add("그래픽카드", `${memory}GB`); add("워크스테이션 그래픽카드", `${memory}GB`); }
  } else if (category === "서버 랙") {
    add("서버랙", text.match(/\d{1,2}\s*U(?![A-Z])/)?.[0]); add("서버랙", text.match(/\d{1,2}\s*U(?![A-Z])/)?.[0], rackSize(normalize(`${requirement.condition} ${requirement.evidence || ""}`)).depth?.value);
  } else if (category === "네트워크") {
    const gigabit = text.match(/(\d{1,3})\s*(?:GBE|GBPS|G\b)/)?.[1]; if (gigabit) { add(`${gigabit}GbE`, "듀얼포트 랜카드"); add(`${gigabit}G`, "랜카드 2포트"); }
  } else if (category === "CASE") {
    const tower = TOWERS[rankIn(TOWERS, text)]?.[0];
    const board = largestFormFactor(text);
    if (tower || board) { add(tower, board, "케이스"); add(tower || "PC", "케이스"); }
  }
  return queries.slice(0, 4);
}
