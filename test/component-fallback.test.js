import test from "node:test";
import ExcelJS from "exceljs";
import { quoteWorkbookBuffer } from "../src/lib/result-artifacts.js";
import assert from "node:assert/strict";
import { applyCompleteProductStrategy } from "../src/lib/complete-products.js";
import { buildCompatibilityContext } from "../src/lib/compatibility.js";
import { canFallBackToComponents, fallBackToComponents } from "../src/lib/component-fallback.js";
import { rankCandidates } from "../src/lib/candidate-selection.js";
import { completeCompatibilityRequirements, refineExtractedRequirements } from "../src/lib/requirement-refinement.js";
import { buildVerifiedQuotePlan, verifyExtraction } from "../src/lib/verified-quote.js";
import { summarizeUsage } from "../src/lib/openai.js";

// 2026-12 공고된 대학 연구용 GPU 서버 규격서의 요구사양을 옮긴 예시
const LINES = [
  "고성능 GPU 서버 System 1", "고성능 액체냉각 방식 GPU 컴퓨팅 서버 1 set",
  "M/B: 상기 CPU 지원, PCIe 5.0 x16 슬롯에 GPU 2장 이상 직접 장착 가능",
  "CPU: 워크스테이션급 프로세서 1개, 24코어 이상, 기본 클럭 4.0GHz 이상, 액체냉각 적용",
  "RAM: DDR5 ECC Registered, 총 384GB 이상", "주 스토리지: M.2 NVMe SSD 1TB 이상", "보조 스토리지: 총 8TB 이상",
  "네트워크: 10GbE 2포트 이상", "전원: N+1 이중화 지원 전원공급장치", "스토퍼 체결방식 이륜 캐스터",
  "19인치 42U 표준 서버 랙 1식", "Size: H2100(42U) x D1200 x W600(19\"), 220V, 15A, 10구 멀티탭 포함",
  "그래픽용어댑터(GPU): 2장 이상", "GPU 메모리: 장당 96GB 이상, ECC 지원", "단정밀도(FP32) 연산 성능: 장당 100 TFLOPS 이상", "System Interface: PCIe 5.0 x16",
  "CPU와 GPU를 액체냉각(Direct Liquid Cooling) 방식으로 냉각할 것",
  "CPU, GPU를 모두 단일 수냉시스템이 냉각하고 시스템의 사용율과 온도를 자동으로 체크하여 수냉시스템을 적응적으로 컨트롤 해야 함",
  "Linux OS, GPU 드라이버, CUDA Toolkit, cuDNN, PyTorch, TensorFlow, Docker 등 설치 후 납품", "무상 보증 3년 이상",
];
const blocks = LINES.map((text, index) => ({ id: `B${index}`, text, location: `규격서 line ${index}` }));
const SERVER = "고성능 GPU 서버 본체";
const row = (category, condition, line, extra = {}) => ({
  id: `R-${category}-${line}-${condition.length}`, category, condition, quantity: 1, evidence: [line].flat().map((index) => LINES[index]).join(" / "),
  evidenceBlockIds: [line].flat().map((index) => `B${index}`), specificationGroup: SERVER, unitQuantity: 1, systemQuantity: 1, priceRole: "component", constraints: [], searchKeywords: [], confidence: 0.9, ...extra,
});
export const notice = () => ({
  title: "연구용 고성능 GPU 서버 구매", budget: 99990000, uncertainties: [],
  requirements: [
    row("서버", "고성능 GPU 서버", 0, { priceRole: "complete_system" }),
    row("MAINBOARD", "상기 CPU를 지원하고 PCIe 5.0 x16 슬롯에 GPU 2장 이상을 직접 장착할 수 있어야 함", 2),
    row("CPU", "워크스테이션급 프로세서 1개, 24코어 이상, 기본 클럭 4.0GHz 이상", 3),
    row("CPU", "CPU와 GPU를 단일 수냉시스템으로 냉각하고 사용률·온도를 자동 체크하여 적응적으로 제어해야 함", 17),
    row("CPU 쿨러", "CPU에 액체냉각을 적용해야 함", 3),
    row("RAM", "DDR5 ECC Registered 메모리 총 384GB 이상", 4),
    row("M.2", "M.2 NVMe SSD 1TB 이상", 5),
    row("보조 스토리지", "보조 스토리지 총 용량 8TB 이상", 6),
    row("네트워크", "10GbE 포트 2개 이상", 7),
    row("전원공급장치", "N+1 이중화 지원 전원공급장치", 8),
    row("캐스터", "스토퍼 체결방식 이륜 캐스터 포함", 9),
    row("서버 랙", "19인치 42U 표준 서버 랙 1식", [10, 11], { specificationGroup: "서버 랙" }),
    row("VGA", "GPU 2장 이상, 장당 메모리 96GB 이상 및 ECC 지원, 장당 FP32 연산성능 100TFLOPS 이상, PCIe 5.0 x16 인터페이스", [12, 13, 14, 15], { quantity: 2, unitQuantity: 2 }),
    row("VGA", "CPU와 GPU를 Direct Liquid Cooling 방식으로 냉각해야 함", 16),
    row("VGA", "GPU 드라이버를 설치 후 납품", 18),
    row("운영체제(O/S)", "Linux OS를 설치 후 납품", 18, { priceRole: "software" }),
    ...["CUDA Toolkit을", "cuDNN을", "PyTorch를", "TensorFlow를", "Docker를"].map((name) => row("소프트웨어", `${name} 설치 후 납품`, 18, { priceRole: "software" })),
    row("보증", "무상 보증 3년 이상", 19, { priceRole: "service", unitQuantity: null }),
  ],
});
const prepare = () => {
  const extraction = completeCompatibilityRequirements(applyCompleteProductStrategy(verifyExtraction(refineExtractedRequirements(notice()), blocks, {})));
  const complete = extraction.requirements.find((item) => item.productSearchMode === "complete_product");
  return { before: extraction, complete, ...fallBackToComponents(extraction, complete) };
};
const named = (list, category) => list.filter((item) => item.category === category);

test("맞는 완제품이 없는 GPU 서버는 부품별 요구사양으로 바꾼다", () => {
  const { before, complete, added } = prepare();
  assert.equal(canFallBackToComponents(before, complete), true);
  assert.equal(named(added, "CPU").length, 1);
  assert.equal(named(added, "VGA").length, 1);
  assert.equal(named(added, "VGA")[0].unitQuantity, 2);
  assert.equal(named(added, "RAM").length, 1);
  assert.equal(added.some((item) => item.productSearchMode === "complete_product"), false);
  assert.equal(added.some((item) => /CUDA|드라이버|보증/.test(item.condition) && item.priceRole !== "non_price"), false);
  assert.equal(added.some((item) => item.verificationStatus === "conflict"), false);
});

test("맞춤 수냉은 쇼핑몰 쿨러로 채우지 않고 제작사 견적으로 남긴다", () => {
  const { added, extraction } = prepare();
  const cooling = added.filter((item) => item.quoteRequestReason);
  assert.equal(cooling.length, 1);
  assert.equal(cooling[0].priceSearchAllowed, false);
  assert.equal(named(added, "CPU 쿨러").length, 0);
  const plan = buildVerifiedQuotePlan(extraction, []);
  const item = plan.configuration.find((value) => value.category === "수냉 시스템");
  assert.match(item.status, /제작사 견적 필요/);
  assert.equal(item.unitPrice, null);
  assert.equal(plan.quoteStatus, "draft");
});

test("무료 Linux는 0원, 보증과 소프트웨어 설치는 가격 항목에서 뺀다", () => {
  const plan = buildVerifiedQuotePlan(prepare().extraction, []);
  const os = plan.configuration.find((item) => item.category === "운영체제(O/S)");
  assert.equal(os.unitPrice, 0);
  assert.ok(os.selectedModel);
  assert.equal(plan.configuration.some((item) => /보증|CUDA|Docker/.test(item.requirement)), false);
});

test("총 용량 조건은 필요한 개수를 계산하고 전체 금액으로 순위를 정한다", () => {
  const ram = named(prepare().added, "RAM")[0];
  const module = (size, unitPrice) => ({ requirementId: ram.id, model: `DDR5-5600 ECC REG ${size}GB`, specification: "RDIMM", unitPrice, compatibilityStatus: "compatible" });
  const { selectable, rejected } = rankCandidates(ram, [module(48, 100), module(96, 180), module(32, 10)]);
  assert.deepEqual(selectable.map((item) => [item.model, item.unitsNeeded]), [["DDR5-5600 ECC REG 96GB", 4], ["DDR5-5600 ECC REG 48GB", 8]]);
  assert.equal(rejected.length, 1);
  const plan = buildVerifiedQuotePlan(prepare().extraction, [module(96, 180)]);
  assert.equal(plan.configuration.find((item) => item.category === "RAM").unitQuantity, 4);
});

test("성능 수치가 모자란 CPU와 그래픽카드, 크기가 작은 랙은 탈락한다", () => {
  const { added, extraction } = prepare();
  const pass = (requirement, model, specification) => rankCandidates(requirement, [{ model, specification, unitPrice: 1000, compatibilityStatus: "review" }]).selectable.length === 1;
  const cpu = named(added, "CPU")[0];
  assert.equal(pass(cpu, "AMD 라이젠 스레드리퍼 PRO 9965WX", "24코어, 48스레드, 기본 클럭 4.2GHz, 최대 클럭 5.4GHz"), true);
  assert.equal(pass(cpu, "인텔 코어 울트라9 285K", "24코어, 기본 클럭 3.7GHz"), false);
  const gpu = named(added, "VGA")[0];
  assert.equal(pass(gpu, "NVIDIA RTX PRO 6000 Blackwell MAX-Q 워크스테이션 에디션 D7 96GB", "ECC, FP32 110 TFLOPS, PCIe 5.0 x16"), true);
  assert.equal(pass(gpu, "NVIDIA RTX 6000 Ada D6 48GB", "ECC, FP32 91.1 TFLOPS, PCIe 4.0 x16"), false);
  const rack = extraction.requirements.find((item) => item.category === "서버 랙");
  assert.equal(pass(rack, "HPS-42TD 서버랙", "42U, 높이 2000mm, 깊이 1000mm, 폭 600mm"), false);
  assert.equal(pass(rack, "42U 서버랙", "42U, H2100 x D1200 x W600mm, 10구 멀티탭"), true);
});

test("그래픽카드가 두 장이면 필요한 전원 출력을 두 장 기준으로 계산한다", () => {
  const gpu = named(prepare().added, "VGA")[0];
  const context = buildCompatibilityContext([{ requirement: gpu, model: "RTX PRO 6000 96GB", specification: "소비전력 300W, 권장 파워 700W" }]);
  assert.ok(context.minimumPowerW > 900);
});

test("모델이 지정된 완제품과 노트북은 부품 견적으로 바꾸지 않는다", () => {
  const { before, complete } = prepare();
  assert.equal(canFallBackToComponents(before, { ...complete, specifiedModel: "Dell Precision 7960" }), false);
  assert.equal(canFallBackToComponents(before, { ...complete, completeProductType: "laptop" }), false);
});

test("API 사용량을 모델별로 합친다", () => {
  const record = { model: "m", inputTokens: 10, cachedTokens: 2, outputTokens: 3, webSearches: 4 };
  assert.deepEqual(summarizeUsage([record, record]).m, { calls: 2, inputTokens: 20, cachedTokens: 4, outputTokens: 6, webSearches: 8 });
});

test("엑셀 견적서에 부품 단가가 채워지고 제작사 견적 항목만 미확인으로 남는다", async () => {
  const { extraction } = prepare();
  const plan = buildVerifiedQuotePlan(extraction, extraction.requirements.filter((item) => ["CPU", "VGA"].includes(item.category)).map((item) => ({ requirementId: item.id, model: item.category === "CPU" ? "AMD 라이젠 스레드리퍼 PRO 9965WX" : "NVIDIA RTX PRO 6000 Blackwell 워크스테이션 에디션 D7 96GB", specification: item.category === "CPU" ? "24코어, 기본 클럭 4.2GHz" : "ECC, FP32 125 TFLOPS, PCIe 5.0 x16", unitPrice: 1000, compatibilityStatus: "compatible" })));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await quoteWorkbookBuffer({ noticeNumber: "T" }, { configuration: plan.configuration, quoteStatus: plan.quoteStatus, qualificationReview: [], risks: [], checklist: [], quoteAudit: plan.audit }, {}, 12));
  const sheet = workbook.getWorksheet(SERVER);
  const rows = sheet.getSheetValues().filter((value) => Array.isArray(value));
  const gpu = rows.find((value) => value[1] === "VGA");
  assert.match(gpu[3], /RTX PRO 6000/);
  assert.equal(gpu[5], 2);
  assert.equal(rows.some((value) => value[1] === "CPU 쿨러"), false);
  assert.match(rows.find((value) => value[1] === "수냉 시스템")[8], /제작사 견적 필요/);
});
