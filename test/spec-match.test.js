import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { rankCandidates } from "../src/lib/candidate-selection.js";
import { evaluateCandidateCompatibility } from "../src/lib/compatibility.js";
import { researchExternalPrices } from "../src/lib/openai.js";
import { quoteWorkbookBuffer } from "../src/lib/result-artifacts.js";
import { evaluateSpecifications, shoppingQueries } from "../src/lib/spec-match.js";
import { buildVerifiedQuotePlan } from "../src/lib/verified-quote.js";

const cases = [
  // [구분, 요구 규격, 상품명, 상품 규격, 기대 판정]
  ["CPU", "인텔 코어 i5-14500 이상", "인텔 코어i5-14세대 14500 (랩터레이크 리프레시) (정품)", "", "met"],
  ["CPU", "인텔 코어 i5-14500 이상", "인텔 코어i7-14세대 14700 (정품)", "", "met"],
  ["CPU", "인텔 코어 i5-14500 이상", "인텔 코어i5-13세대 13400 (정품)", "", "unmet"],
  ["CPU", "인텔 코어 i5-14500 이상", "인텔 코어 울트라5 시리즈2 225 (애로우레이크)", "", "review"],
  ["CPU", "Intel Core Ultra 5 225", "인텔 코어 울트라5 시리즈2 225 (정품)", "", "met"],
  ["CPU", "Intel Core Ultra 7 265K", "인텔 코어 울트라7 265 (정품)", "", "unmet"],
  ["CPU", "인텔 Core i5 14세대 이상, 10코어 이상, 4.7GHz 이상", "인텔 코어i5-14세대 14500", "14코어, 최대 5.0GHz", "met"],
  ["CPU", "인텔 Core i5 14세대 이상, 16코어 이상", "인텔 코어i5-14세대 14500", "14코어", "unmet"],
  ["CPU", "Intel Xeon Gold 6430", "인텔 제온 골드 6430 (사파이어 래피즈)", "", "met"],
  ["MAINBOARD", "H610 이상, DDR5", "MSI PRO B760M-E DDR5", "", "met"],
  ["VGA", "RTX 5060 Ti 16GB 이상", "이엠텍 지포스 RTX 5060 Ti MIRACLE X3 D7 8GB", "권장 파워 600W", "unmet"],
  ["CPU", "AMD 라이젠 5 9600X 이상", "AMD 라이젠7-6세대 9700X (그래니트 릿지)", "", "met"],
  ["RAM", "DDR5 16GB 이상", "삼성전자 DDR5-5600 16GB", "", "met"],
  ["RAM", "DDR5 16GB 이상", "삼성전자 DDR5-5600 32GB", "", "met"],
  ["RAM", "DDR5 16GB 이상", "삼성전자 DDR5-5600 8GB", "", "unmet"],
  ["RAM", "DDR5 16GB 이상", "삼성전자 DDR4-3200 16GB", "", "unmet"],
  ["RAM", "DDR5 16GB 이상", "삼성전자 노트북 DDR5-5600 16GB", "SO-DIMM", "unmet"],
  ["RAM", "DDR5 PC5-44800 16GB", "SK하이닉스 DDR5-5600 16GB", "", "met"],
  ["M.2", "M.2 NVMe SSD 512GB 이상", "삼성전자 990 EVO Plus M.2 NVMe 1TB", "", "met"],
  ["M.2", "M.2 NVMe SSD 512GB 이상", "SK하이닉스 P31 M.2 NVMe 500GB", "", "unmet"],
  ["M.2", "NVMe SSD 1024GB 이상", "WD SN850X M.2 NVMe 1TB", "TBW 600TB, DRAM 1GB", "met"],
  ["M.2", "NVMe SSD 1TB 이상", "마이크론 MX500 SATA 1TB", "", "unmet"],
  ["HDD", "HDD 2TB 7200RPM 이상", "Seagate BarraCuda 4TB", "5400RPM, SATA 6Gb/s", "unmet"],
  ["POWER", "정격 600W 이상 80PLUS BRONZE 이상", "마이크로닉스 Classic II 700W 80PLUS GOLD", "", "met"],
  ["POWER", "정격 600W 이상 80PLUS BRONZE 이상", "마이크로닉스 Classic II 풀체인지 700W 80PLUS브론즈", "+12V 648W", "met"],
  ["POWER", "정격 600W 이상 80PLUS BRONZE 이상", "마이크로닉스 500W 80PLUS GOLD", "", "unmet"],
  ["VGA", "RTX 4060 8GB 이상", "MSI 지포스 RTX 5060 벤투스 2X D7 8GB", "", "met"],
  ["VGA", "RTX 4060 8GB 이상", "지포스 RTX 3050 6GB", "", "unmet"],
  ["VGA", "RTX 5070 Ti 이상", "지포스 RTX 5070 D7 12GB", "", "unmet"],
  ["VGA", "RTX 4060 이상", "라데온 RX 7600 8GB", "", "review"],
  ["MAINBOARD", "B760 칩셋 이상, LGA1700, DDR5 4슬롯, M.2 2개 이상", "ASUS PRIME B760M-A D5", "소켓1700, DDR5 4슬롯, M.2 2개", "met"],
  ["MAINBOARD", "B760 칩셋 이상", "ASRock H610M-HDV", "", "unmet"],
  ["CPU 쿨러", "LGA1700 지원 공랭, TDP 180W 이상", "DEEPCOOL AG400", "LGA1851/1700/1200, AM5, 공랭, TDP 220W", "met"],
  ["CPU 쿨러", "LGA1700 지원 공랭, TDP 180W 이상", "기본형 쿨러", "LGA1700, 공랭, TDP 95W", "unmet"],
  ["CASE", "미들타워, M-ATX 지원", "darkFlash DB330M 미들타워", "ATX, M-ATX, Mini-ITX 지원", "met"],
  ["CASE", "미들타워, ATX 지원", "미니타워 케이스", "M-ATX, Mini-ITX", "unmet"],
  ["운영체제(O/S)", "Windows 11 Pro 정품", "Microsoft Windows 11 Home FPP", "", "unmet"],
  ["모니터", "27인치 이상 QHD 100Hz 이상", "LG전자 27인치 모니터", "2560x1440, 120Hz", "met"],
];

for (const [category, condition, model, specification, expected] of cases) {
  test(`규격 비교: ${category} "${condition}" ↔ ${model} = ${expected}`, () => {
    const result = evaluateSpecifications({ category, condition, priceRole: "component", constraints: [] }, { model, specification });
    assert.equal(result.specStatus, expected, JSON.stringify(result.specChecks));
  });
}

test("상한 조건은 이하로 비교한다", () => {
  const requirement = { category: "POWER", condition: "정격 500W 이하", constraints: [] };
  assert.equal(evaluateSpecifications(requirement, { model: "파워 700W" }).specStatus, "unmet");
  assert.equal(evaluateSpecifications(requirement, { model: "파워 450W" }).specStatus, "met");
});

test("전용 판정기가 없는 조건은 AI가 읽은 실제 값을 코드가 비교한다", () => {
  const requirement = { category: "CASE", condition: "미들타워", constraints: [{ field: "전면 USB 3.0", operator: ">=", value: "2", unit: "개" }, { field: "무상보증", operator: ">=", value: "2", unit: "년" }] };
  const evaluate = (usb, warranty) => evaluateSpecifications(requirement, { model: "미들타워 A", attributes: [{ name: "전면 USB 3.0", value: usb }, { name: "무상보증", value: warranty }] });
  assert.equal(evaluate("2개", "36개월").specStatus, "met");
  assert.equal(evaluate("1개", "36개월").specStatus, "unmet");
  assert.equal(evaluate("확인 불가", "2년").specStatus, "review");
});

test("메모리 묶음 규격은 모듈 용량과 1대당 수량을 함께 본다", () => {
  const requirement = (unitQuantity) => ({ category: "RAM", condition: "DDR5 32GB (16GB x 2)", unitQuantity, constraints: [] });
  assert.equal(evaluateSpecifications(requirement(2), { model: "삼성전자 DDR5-5600 16GB" }).specStatus, "met");
  assert.equal(evaluateSpecifications(requirement(1), { model: "삼성전자 DDR5-5600 16GB" }).specStatus, "unmet");
  assert.equal(evaluateSpecifications(requirement(1), { model: "G.SKILL DDR5-6000 패키지 32GB(16Gx2)" }).specStatus, "met");
  assert.equal(evaluateSpecifications(requirement(2), { model: "G.SKILL DDR5-6000 패키지 32GB(16Gx2)" }).specStatus, "review");
});

test("규격을 모두 채운 상품 중 저렴한 것을 고르고 미달 상품은 더 싸도 고르지 않는다", () => {
  const requirement = { id: "SSD", category: "M.2", condition: "M.2 NVMe SSD 512GB 이상", priceRole: "component", constraints: [] };
  const item = (model, unitPrice) => ({ model, unitPrice, compatibilityStatus: "compatible", source: "컴퓨존" });
  const { selectable, rejected } = rankCandidates(requirement, [item("A M.2 NVMe 2TB", 300), item("B M.2 NVMe 1TB", 150), item("C M.2 NVMe 500GB", 50)]);
  assert.deepEqual(selectable.map((candidate) => candidate.model), ["B M.2 NVMe 1TB", "A M.2 NVMe 2TB"]);
  assert.match(rejected[0].rejectionReasons.join(), /512GB 이상 → 500GB/);
});

test("규격 정보가 없는 상품은 이름이 비슷해도 고르지 않는다", () => {
  const requirement = { id: "COOLER", category: "CPU 쿨러", condition: "LGA1700 공랭 쿨러 TDP 180W 이상", constraints: [] };
  const { selectable } = rankCandidates(requirement, [{ model: "공랭 CPU 쿨러", unitPrice: 10000, compatibilityStatus: "compatible", source: "컴퓨존" }]);
  assert.equal(selectable.length, 0);
});

test("완제품은 확인된 조건이 절반 미만이면 고르지 않고 무게 같은 상한 조건도 비교한다", () => {
  const requirement = { id: "NB", category: "노트북 완제품", condition: "노트북", priceRole: "complete_system", productSearchMode: "complete_product", completeProductType: "laptop", searchProfile: { specificationLines: ["CPU: Intel Core Ultra 5 225H 이상"] }, constraints: [{ field: "RAM 용량", operator: ">=", value: "16", unit: "GB" }, { field: "M.2 용량", operator: ">=", value: "512", unit: "GB" }, { field: "노트북 무게", operator: "<=", value: "1.5", unit: "kg" }] };
  const laptop = (model, values) => ({ model, unitPrice: 1000000, specification: "인텔 코어 울트라7 255H", matchScore: 20, compatibilityStatus: "review", attributes: Object.entries(values).map(([name, value]) => ({ name, value })) });
  const { selectable, rejected } = rankCandidates(requirement, [laptop("가벼운 노트북", { "RAM 용량": "16GB", "M.2 용량": "1TB", "노트북 무게": "1,199g" }), laptop("무거운 노트북", { "RAM 용량": "16GB", "M.2 용량": "512GB", "노트북 무게": "2.1kg" }), laptop("정보 없는 노트북", {})]);
  assert.deepEqual(selectable.map((item) => item.model), ["가벼운 노트북"]);
  assert.equal(rejected.length, 2);
});

test("쇼핑몰 검색어는 짧은 상품 용어로 만들고 한 단계 높은 규격도 포함한다", () => {
  assert.deepEqual(shoppingQueries({ category: "M.2", condition: "M.2 NVMe SSD 512GB 이상" }), ["M.2 NVMe SSD 512GB", "M.2 NVMe SSD 1TB"]);
  assert.deepEqual(shoppingQueries({ category: "POWER", condition: "정격 600W 이상 80PLUS BRONZE 이상" }), ["파워 600W 브론즈", "파워 700W 브론즈", "파워 600W"]);
  assert.equal(shoppingQueries({ category: "CPU", condition: "인텔 코어 i5-14500 이상" })[0], "i5-14500");
});

test("여러 소켓을 지원하는 쿨러와 ATX·M-ATX 겸용 케이스를 비호환으로 오인하지 않는다", () => {
  assert.equal(evaluateCandidateCompatibility({ category: "CPU 쿨러" }, { model: "AG400", specification: "LGA1851/1700/1200, AM5" }, { cpuSocket: "LGA1700" }).compatibilityStatus, "compatible");
  assert.equal(evaluateCandidateCompatibility({ category: "CPU 쿨러" }, { model: "X", specification: "AM4, AM5" }, { cpuSocket: "LGA1700" }).compatibilityStatus, "incompatible");
  assert.equal(evaluateCandidateCompatibility({ category: "CASE" }, { model: "케이스", specification: "ATX, M-ATX 지원" }, { mainboardFormFactor: "ATX" }).compatibilityStatus, "compatible");
  assert.equal(evaluateCandidateCompatibility({ category: "M.2", condition: "NVMe SSD 1TB" }, { model: "990 EVO M.2 NVMe 1TB" }, {}).compatibilityStatus, "compatible");
});

const product = (sourceName, matchedModel, unitPrice) => ({ category: "M.2", requestedModel: "", matchedModel, specification: "", unitPrice, sourceName, sourceUrl: { 컴퓨존: "https://www.compuzone.co.kr/product/product_detail.htm?ProductNo=1", 가이드컴: "https://www.guidecom.co.kr/shop/detail.php?no=1", 다나와: "https://prod.danawa.com/info/?pcode=1" }[sourceName], checkedAt: "2026-12-31", confidence: "high", status: "판매중", compatibilityStatus: "compatible", compatibilityNotes: [], attributes: [] });
const ssd = { id: "SSD", category: "M.2", model: "M.2 NVMe SSD 512GB 이상", condition: "M.2 NVMe SSD 512GB 이상", priceRole: "component", constraints: [], quantity: 10, unitQuantity: 1, systemQuantity: 10, specificationGroup: "본체사양 1", verificationStatus: "verified" };
const siteFetch = (bySite, requests = []) => async (url, options) => {
  const request = JSON.parse(options.body);
  requests.push(request);
  const products = bySite(request.tools[0].filters.allowed_domains[0], requests.length);
  if (!products) return { ok: false, status: 500, json: async () => ({}) };
  return { ok: true, json: async () => ({ output_text: JSON.stringify({ products }) }) };
};

test("컴퓨존에 후보가 있어도 다른 쇼핑몰까지 비교해 고른다", async () => {
  const requests = [];
  const result = await researchExternalPrices({ settings: { apiKey: "x" }, requirement: ssd, fetchImpl: siteFetch((site) => ({ "compuzone.co.kr": [product("컴퓨존", "A M.2 NVMe 1TB", 150000)], "guidecom.co.kr": [product("가이드컴", "B M.2 NVMe 1TB", 130000)], "danawa.com": [product("다나와", "C M.2 NVMe 500GB", 60000)] })[site], requests) });
  assert.equal(requests.length, 3);
  assert.deepEqual(result.candidates.map((item) => item.sourceName), ["가이드컴", "컴퓨존"]);
  assert.equal(result.rejected[0].sourceName, "다나와");
  assert.ok(JSON.parse(requests[0].input).requiredSpecs.some((item) => item.name === "저장 용량"));
});

test("맞는 상품이 없으면 탈락 사유를 알려 주고 한 번 더 넓게 검색한다", async () => {
  const requests = [];
  const result = await researchExternalPrices({ settings: { apiKey: "x" }, requirement: ssd, fetchImpl: siteFetch((site, count) => site !== "danawa.com" ? [] : count <= 3 ? [product("다나와", "C M.2 NVMe 500GB", 60000)] : [product("다나와", "D M.2 NVMe 1TB", 120000)], requests) });
  assert.equal(requests.length, 6);
  assert.match(requests[3].instructions, /512GB 이상 → 500GB/);
  assert.equal(result.candidates[0].matchedModel, "D M.2 NVMe 1TB");
});

test("쇼핑몰 한 곳의 검색 실패가 전체 분석을 멈추지 않는다", async () => {
  const result = await researchExternalPrices({ settings: { apiKey: "x" }, requirement: ssd, fetchImpl: siteFetch((site) => site === "guidecom.co.kr" ? null : site === "danawa.com" ? [product("다나와", "D M.2 NVMe 1TB", 120000)] : []) });
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(result.failedSites, ["가이드컴"]);
});

test("견적서에 규격 대조와 후보 비교를 넣고 부가세를 이중으로 더하지 않는다", async () => {
  const candidate = (model, unitPrice) => ({ requirementId: "SSD", model, unitPrice, source: "컴퓨존", sourceUrl: "https://www.compuzone.co.kr/product/product_detail.htm?ProductNo=1", checkedAt: "2026-12-31", compatibilityStatus: "compatible", compatibilityNotes: [], status: "판매중" });
  const plan = buildVerifiedQuotePlan({ requirements: [ssd] }, [candidate("A M.2 NVMe 1TB", 110000), candidate("B M.2 NVMe 2TB", 220000), candidate("C M.2 NVMe 500GB", 50000)]);
  assert.equal(plan.configuration[0].selectedModel, "A M.2 NVMe 1TB");
  const buffer = await quoteWorkbookBuffer({ noticeNumber: "1", title: "t", organization: "o", deadline: "d" }, { configuration: plan.configuration, quoteStatus: "ready", qualificationReview: [], risks: [], checklist: [], quoteAudit: plan.audit }, {}, 12);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert.deepEqual(workbook.getWorksheet("규격대조").getRow(2).values.slice(4, 8), ["저장 용량", "512GB 이상", "1TB", "충족"]);
  assert.deepEqual([2, 3, 4].map((row) => workbook.getWorksheet("후보비교").getCell(row, 4).value), ["선정", "차순위", "규격 미달·확인 부족"]);
  const formulas = [];
  workbook.getWorksheet("본체사양 1").eachRow((row) => { if (["부가세"].includes(row.getCell(1).value) || /^공급가액/.test(row.getCell(1).value)) formulas.push(row.getCell(6).formula); });
  assert.match(formulas[0], /\/1\.1/);
  assert.doesNotMatch(formulas[1], /10%/);
});
