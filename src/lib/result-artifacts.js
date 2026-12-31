import ExcelJS from "exceljs";
import { buildQuoteGroups, isCompleteProductSearchItem, isWholeSystemItem } from "./quote-structure.js";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch]);
const won = (value) => value == null ? "미확인" : `${Number(value).toLocaleString("ko-KR")}원`;
const moneyFormat = '#,##0"원"';

export function reportToDashboardHtml(notice, report, extraction = {}) {
  const configuration = report.configuration.filter((item) => (!isWholeSystemItem(item) || isCompleteProductSearchItem(item)) && item.priceRole !== "non_price");
  const hasCompleteProducts = configuration.some(isCompleteProductSearchItem);
  const priced = configuration.filter((item) => Number.isFinite(item.unitPrice));
  const total = priced.reduce((sum, item) => sum + item.unitPrice * (item.quantity || 0), 0);
  const incomplete = configuration.filter((item) => item.unitPrice == null || !(Number(item.quantity) > 0));
  const decisionClass = report.decision === "참가" ? "go" : report.decision === "포기" ? "stop" : "conditional";
  const list = (items) => items.map((item) => `<li>${esc(item)}</li>`).join("");
  const source = (value) => /^https:\/\//i.test(value || "") ? `<a href="${esc(value)}" target="_blank" rel="noreferrer">${/\/search/i.test(value) ? "검색 링크" : "상품 링크"} ↗</a>` : esc(value);
  const rows = configuration.map((item) => `<tr><td>${esc(item.specificationGroup || "공통")}</td><td>${esc(item.category)}</td><td>${esc(item.requirement)}</td><td>${esc(item.selectedModel || "확인 필요")}</td><td class="num">${item.unitPrice == null ? "-" : won(item.unitPrice)}</td><td class="num">${esc(item.quantity ?? "-")}</td><td>${source(item.source)}</td><td><span class="tag">${esc(item.status)}</span></td></tr>`).join("");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(notice.title)} - 입찰참가판단 대시보드</title><style>
  :root{--navy:#12372a;--green:#0c694c;--cream:#f7f5ef;--line:#dce3dc;--text:#1e2923;--muted:#66736c;--amber:#b7791f;--red:#b33a2b}*{box-sizing:border-box}body{margin:0;background:var(--cream);color:var(--text);font-family:"Malgun Gothic",Arial,sans-serif}.wrap{max-width:1440px;margin:auto;padding:32px}.hero{padding:30px;border-radius:22px;background:linear-gradient(135deg,var(--navy),#195b43);color:white}.eyebrow{font-size:13px;letter-spacing:.12em;opacity:.8}.hero h1{margin:10px 0 18px;font-size:30px}.decision{display:inline-flex;padding:10px 16px;border-radius:999px;background:#fff;color:var(--navy);font-weight:800}.decision.conditional{color:var(--amber)}.decision.stop{color:var(--red)}.summary{max-width:1050px;line-height:1.75}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:18px 0}.card,.panel{background:white;border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 7px 24px #153d2710}.card .label{color:var(--muted);font-size:13px}.card .value{margin-top:9px;font-size:20px;font-weight:800}.columns{display:grid;grid-template-columns:1fr 1fr;gap:18px}.panel{margin-bottom:18px}.panel h2{margin:0 0 14px;font-size:19px}.panel li{margin:9px 0;line-height:1.55}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th{background:#e8f0eb;text-align:left;padding:12px;white-space:nowrap}td{padding:12px;border-bottom:1px solid #e8ece9;vertical-align:top;line-height:1.45}.num{text-align:right;white-space:nowrap}.tag{display:inline-block;background:#edf2ef;border-radius:999px;padding:5px 8px}footer{color:var(--muted);font-size:12px;text-align:center;padding:12px}@media(max-width:900px){.grid{grid-template-columns:1fr 1fr}.columns{grid-template-columns:1fr}.wrap{padding:16px}}@media print{body{background:white}.wrap{max-width:none;padding:0}.card,.panel{box-shadow:none;break-inside:avoid}}
  </style></head><body><main class="wrap"><section class="hero"><div class="eyebrow">WITHBID-PPBM · PROCUREMENT DECISION</div><h1>${esc(notice.title)}</h1><div class="decision ${decisionClass}">${esc(report.decision)}</div><p class="summary">${esc(report.summary)}</p></section><section class="grid"><div class="card"><div class="label">공고번호</div><div class="value">${esc(notice.noticeNumber)}</div></div><div class="card"><div class="label">수요기관</div><div class="value">${esc(notice.organization || "확인 필요")}</div></div><div class="card"><div class="label">마감일</div><div class="value">${esc(notice.deadline)}</div></div><div class="card"><div class="label">예산 / 견적 원가</div><div class="value">${won(extraction.budget)} / ${incomplete.length ? `미확인 (${incomplete.length}개 항목)` : won(total || null)}</div></div></section><section class="columns"><div><article class="panel"><h2>자격·인증 검토</h2><ul>${list(report.qualificationReview)}</ul></article><article class="panel"><h2>주요 리스크</h2><ul>${list(report.risks)}</ul></article></div><article class="panel"><h2>실무 확인 체크리스트</h2><ul>${list(report.checklist)}</ul></article></section><article class="panel"><h2>${hasCompleteProducts ? "사양별 완제품·부품 견적" : "사양별 부품 구성 견적"}</h2><div class="table-wrap"><table><thead><tr><th>사양 그룹</th><th>구분</th><th>요구사양</th><th>선정 모델</th><th>단가</th><th>전체수량</th><th>가격 출처</th><th>상태</th></tr></thead><tbody>${rows}</tbody></table></div></article><footer>${hasCompleteProducts ? "노트북·서버는 단일 완제품 모델의 판매가격을 적용하고, 조립형 데스크탑은 구성 부품 원가를 합산했습니다." : "완제품 본체 가격은 제외하고, 사양별 구성 부품 원가를 합산한 결과입니다."} 미확인 항목이 있으면 총액을 확정하지 않으며 최종 투찰 전 원문과 담당자 검토가 필요합니다.</footer></main></body></html>`;
}

const componentTemplate = [
  ["CASE", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["MAINBOARD", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["CPU", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["CPU 쿨러", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["RAM", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["M.2", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["HDD", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["POWER", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["VGA", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["운영체제(O/S)", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["K/B(OEM)", { requirement:null, model:"WITHUS OEM K/B(USB)", unitPrice:10000, quantity:1 }],
  ["MOUSE(OEM)", { requirement:null, model:"WITHUS OEM MOUSE(USB)", unitPrice:5500, quantity:1 }],
  ["마우스패드", { requirement:null, model:"WITHUS MOUSE PAD", unitPrice:1100, quantity:1 }],
  ["옵션 1", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["옵션 2", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["옵션 3", { requirement:null, model:null, unitPrice:null, quantity:null }],
  ["박스(OEM)", { requirement:"데스크탑 미들박스", model:"데스크탑 미들박스", unitPrice:4000, quantity:1 }],
  ["배송비", { requirement:"배송비", model:"배송비", unitPrice:5000, quantity:1 }],
  ["입가공비", { requirement:"데스크탑 입가공비", model:"데스크탑 입가공비", unitPrice:13200, quantity:1 }],
  ["납품설치비", { requirement:"납품설치비", model:"납품설치비", unitPrice:30000, quantity:1 }],
];
const requiredComputerCategories = new Set(["CASE", "MAINBOARD", "CPU", "CPU 쿨러", "RAM", "M.2", "POWER"]);
const optionalOnlyWhenRequested = new Set(["HDD", "VGA", "운영체제(O/S)"]);

function makeRows(group) {
  const hasCompleteProduct = group.items.some(isCompleteProductSearchItem);
  if (hasCompleteProduct) return group.items.map((item) => ({
    category:item.category, requirement:item.requirement || null, selectedModel:item.selectedModel || null,
    unitPrice:item.unitPrice, unitQuantity:item.unitQuantity, source:item.source || null, status:item.status || null,
  }));
  const used = new Set();
  const isComputerGroup = /^본체사양\s*\d+/i.test(group.name) || group.items.some((item) => ["CPU", "MAINBOARD", "RAM", "VGA"].includes(item.category));
  const isServerGroup = /서버|SERVER/i.test(group.name) || group.items.some((item) => /서버|SERVER/i.test(`${item.requirement || ""} ${item.evidence || ""}`));
  const rows = [];
  const rowFor = (category, defaults, item) => {
    // CASE는 랙마운트 GPU 서버처럼 베어본 완제품 자체가 정상적인 선정 결과일 수 있으므로 이 오인식 필터에서 제외한다.
    // 그래픽카드의 정식 제품명에도 "워크스테이션 에디션"이 들어간다.
    const wholeSystemMistake = !["CASE", "VGA"].includes(category) && item && /데스크[탑톱]|완제품|워크스테이션|프로맥스/i.test(String(item.selectedModel || ""));
    return {
      category,
      requirement:item?.requirement || defaults.requirement,
      selectedModel:wholeSystemMistake ? null : item?.selectedModel || defaults.model,
      unitPrice:wholeSystemMistake ? null : item?.unitPrice ?? defaults.unitPrice,
      unitQuantity:item?.unitQuantity ?? defaults.quantity,
      source:wholeSystemMistake ? null : item?.source || null,
      status:wholeSystemMistake ? "완제품 가격 오인식 제외 · 해당 부품 단가 재확인" : item?.status || (defaults.requirement ? "기본 원가" : null),
    };
  };
  if (isComputerGroup) for (const [category, originalDefaults] of componentTemplate) {
    if (isServerGroup && ["K/B(OEM)", "MOUSE(OEM)", "마우스패드", "옵션 1", "옵션 2", "옵션 3", "박스(OEM)", "배송비", "입가공비", "납품설치비"].includes(category)) continue;
    const defaults = originalDefaults;
    const matches = group.items.map((item, index) => ({ item, index })).filter(({ item, index }) => !used.has(index) && item.category === category);
    if (!matches.length) {
      if (category === "CPU 쿨러" && group.items.some((item) => item.category === "수냉 시스템")) continue;
      if (optionalOnlyWhenRequested.has(category)) continue;
      rows.push(rowFor(category, defaults, null));
      continue;
    }
    for (const { item, index } of matches) {
      used.add(index);
      rows.push(rowFor(category, defaults, item));
    }
  }
  for (const [index, item] of group.items.entries()) if (!used.has(index)) rows.push({
    category:item.category, requirement:item.requirement || null, selectedModel:item.selectedModel || null,
    unitPrice:item.unitPrice, unitQuantity:item.unitQuantity, source:item.source || null, status:item.status || null,
  });
  return rows;
}

function safeSheetName(value, used) {
  const base = String(value || "사양").replace(/[\\/?*\[\]:]/g, " ").trim().slice(0, 27) || "사양";
  let name = base; let suffix = 2;
  while (used.has(name)) name = `${base.slice(0, 24)}_${suffix++}`;
  used.add(name); return name;
}

function styleTitle(sheet, title) {
  sheet.mergeCells("A1:H2"); sheet.getCell("A1").value = title;
  sheet.getCell("A1").font = { name:"맑은 고딕", size:22, bold:true, color:{argb:"FFFFFFFF"} };
  sheet.getCell("A1").alignment = { vertical:"middle", horizontal:"center" };
  sheet.getCell("A1").fill = { type:"pattern", pattern:"solid", fgColor:{argb:"FF12372A"} };
}

function styleHeader(row) {
  row.height = 28;
  row.eachCell((cell) => { cell.font={bold:true,color:{argb:"FFFFFFFF"}}; cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF0C694C"}}; cell.alignment={vertical:"middle",horizontal:"center"}; });
}

function addMetadata(sheet, notice, extraction, targetMargin, group = null) {
  const meta = group
    ? [["사양 그룹",group.name,"납품수량",group.systemQuantity],["공고번호",notice.noticeNumber,"수요기관",notice.organization || "확인 필요"],["목표마진",targetMargin / 100,"예산(부가세 포함)",extraction.budget ?? null]]
    : [["공고번호",notice.noticeNumber,"공고명",notice.title],["수요기관",notice.organization || "확인 필요","마감일",notice.deadline],["예산(부가세 포함)",extraction.budget ?? null,"목표마진",targetMargin / 100]];
  meta.forEach((values, index) => { const r=4+index; sheet.getCell(r,1).value=values[0]; sheet.mergeCells(r,2,r,3); sheet.getCell(r,2).value=values[1]; sheet.getCell(r,4).value=values[2]; sheet.mergeCells(r,5,r,8); sheet.getCell(r,5).value=values[3]; for(const c of [1,4]){sheet.getCell(r,c).font={bold:true,color:{argb:"FF385448"}};sheet.getCell(r,c).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE8F0EB"}};} });
}

const specLabels = { met:"충족", unmet:"미달", unknown:"확인 필요" };
const specFills = { met:"FFE6F4EA", unmet:"FFFCE8E6", unknown:"FFFFF4D6" };

function comparisonSheet(workbook, name, header, widths, rows) {
  const sheet = workbook.addWorksheet(name, { views:[{showGridLines:false,state:"frozen",ySplit:1}] });
  sheet.columns = widths.map((width) => ({ width }));
  sheet.addRow(header); styleHeader(sheet.getRow(1));
  for (const { values, fill, statusColumn } of rows) {
    const row = sheet.addRow(values);
    row.alignment = { vertical:"middle", wrapText:true };
    if (fill) row.getCell(statusColumn).fill = { type:"pattern", pattern:"solid", fgColor:{argb:fill} };
    row.eachCell({ includeEmpty:true }, (cell) => { cell.border = {bottom:{style:"thin",color:{argb:"FFD9E0DB"}}}; if (cell.value?.hyperlink) cell.font = {color:{argb:"FF0563C1"},underline:true}; });
  }
  sheet.autoFilter = { from:{row:1,column:1}, to:{row:sheet.rowCount,column:header.length} };
  sheet.pageSetup = { orientation:"landscape", fitToPage:true, fitToWidth:1, fitToHeight:0 };
  return sheet;
}

function addSpecificationSheet(workbook, configuration) {
  const rows = configuration.flatMap((item) => (item.specChecks || []).map((check) => ({
    values:[item.specificationGroup || "공통", item.category, item.selectedModel, check.name, check.required, check.actual || "상품 정보에 없음", specLabels[check.status], check.note || null],
    fill:specFills[check.status], statusColumn:7,
  })));
  if (rows.length) comparisonSheet(workbook, "규격대조", ["사양 그룹","구분","선정모델","규격 항목","요구 규격","실제 규격","판정","비고"], [16,16,42,18,24,28,12,40], rows);
}

function addCandidateSheet(workbook, configuration) {
  const rows = configuration.flatMap((item) => (item.candidates || []).map((candidate, index) => {
    const selected = candidate.selectable && index === 0;
    const source = candidate.source === "company_price_list" ? "자사 단가표" : candidate.source;
    return {
      values:[item.specificationGroup || "공통", item.category, item.requirement, selected ? "선정" : candidate.selectable ? "차순위" : "규격 미달·확인 부족", candidate.model, candidate.unitPrice, /^https:\/\//i.test(candidate.sourceUrl || "") ? { text:source || "상품 링크", hyperlink:candidate.sourceUrl } : source, String(candidate.checkedAt || "").slice(0, 10) || null, candidate.notes.length ? candidate.notes.join(", ") : "요구 규격 충족"],
      fill:selected ? specFills.met : candidate.selectable ? null : specFills.unmet, statusColumn:4,
    };
  }));
  if (!rows.length) return;
  const sheet = comparisonSheet(workbook, "후보비교", ["사양 그룹","구분","요구 규격","판정","상품","판매가(부가세 포함)","판매처","조회일","확인·탈락 사유"], [16,14,36,18,44,18,14,13,52], rows);
  sheet.getColumn(6).numFmt = moneyFormat;
}

export async function quoteWorkbookBuffer(notice, report, extraction = {}, targetMargin = 12) {
  const workbook = new ExcelJS.Workbook(); workbook.creator="WITHBID-PPBM"; workbook.created=new Date();
  const groups = buildQuoteGroups(report.configuration);
  const usedSheetNames = new Set(["통합견적", "규격대조", "후보비교", "검토사항"]);
  const details = groups.map((group) => ({ group, rows:makeRows(group), sheetName:safeSheetName(group.name, usedSheetNames) }));

  const summary = workbook.addWorksheet("통합견적", { views:[{showGridLines:false,state:"frozen",ySplit:9}] });
  summary.columns=[{width:20},{width:42},{width:26},{width:13},{width:18},{width:17},{width:18},{width:15}];
  const quoteStatus = report.quoteStatus || (report.quoteAudit?.some((item) => item.severity === "blocking") ? "draft" : "ready");
  const quoteStatusLabel = quoteStatus === "ready" ? "견적 완료" : quoteStatus === "review" ? "검토 필요" : "견적 초안 · 필수항목 미확인";
  styleTitle(summary, quoteStatus === "ready" ? "사양별 통합 견적서" : "사양별 통합 견적 초안"); addMetadata(summary, notice, extraction, targetMargin);
  summary.getCell("A8").value="견적 상태"; summary.getCell("A8").font={bold:true,color:{argb:"FF385448"}}; summary.getCell("B8").value=quoteStatusLabel; summary.getCell("B8").font={bold:true,color:{argb:quoteStatus === "ready" ? "FF0C694C" : "FFB33A2B"}};
  summary.getRow(9).values=["사양 그룹","구성 설명","1대당 원가(부가세 포함)","납품수량","공급가액","부가세","합계","미확인 단가"];
  styleHeader(summary.getRow(9));

  const detailRefs = [];
  for (const detail of details) {
    const { group, rows, sheetName } = detail;
    const hasCompleteProduct = group.items.some(isCompleteProductSearchItem);
    const sheet = workbook.addWorksheet(sheetName, { views:[{showGridLines:false,state:"frozen",ySplit:9}] });
    sheet.columns=[{width:18},{width:42},{width:38},{width:24},{width:12},{width:18},{width:20},{width:28}];
    styleTitle(sheet, `${group.name} ${hasCompleteProduct ? "완제품" : "부품 구성"} ${quoteStatus === "ready" ? "견적" : "견적 초안"}`); addMetadata(sheet, notice, extraction, targetMargin, group);
    sheet.getCell("A8").value="견적 상태"; sheet.getCell("A8").font={bold:true,color:{argb:"FF385448"}}; sheet.getCell("B8").value=quoteStatusLabel; sheet.getCell("B8").font={bold:true,color:{argb:quoteStatus === "ready" ? "FF0C694C" : "FFB33A2B"}};
    sheet.getCell("B6").numFmt="0.0%"; sheet.getCell("E6").numFmt=moneyFormat;
    sheet.getRow(9).values=["구분","요구사양","선정모델",hasCompleteProduct ? "완제품 단가(부가세 포함)" : "부품단가(부가세 포함)","1대당 수량","1대당 금액","가격 출처","매칭 상태"];
    styleHeader(sheet.getRow(9));
    const start=10;
    rows.forEach((item,index)=>{const r=start+index;const isLink=/^https:\/\//i.test(item.source||"");const linkLabel=/\/search/i.test(item.source||"")?"검색 링크":"상품 링크";sheet.getRow(r).values=[item.category,item.requirement,item.selectedModel,item.unitPrice,item.unitQuantity,{formula:`IF(OR(C${r}="",D${r}="",E${r}=""),"",D${r}*E${r})`},isLink?{text:linkLabel,hyperlink:item.source}:item.source,item.status];sheet.getRow(r).height=Math.max(34,...[[item.requirement,24],[item.selectedModel,22],[item.status,16]].map(([text,perLine])=>Math.min(200,Math.ceil(String(text||"").length/perLine)*14+6)));sheet.getRow(r).alignment={vertical:"middle",wrapText:true};if(isLink)sheet.getCell(r,7).font={color:{argb:"FF0563C1"},underline:true};});
    const end=start+rows.length-1; const subtotal=end+1; const groupTotal=subtotal+1; const vat=groupTotal+1; const grand=vat+1; const missing=grand+1;
    sheet.mergeCells(subtotal,1,subtotal,5); sheet.getCell(subtotal,1).value=quoteStatus === "ready" ? "1대당 원가 (부가세 포함)" : "1대당 원가 (부가세 포함, 필수항목 확인 후 계산)"; sheet.getCell(subtotal,6).value={formula:`IF(F${missing}>0,"",IF(COUNT(F${start}:F${end})=0,"",SUM(F${start}:F${end})))`};
    sheet.mergeCells(groupTotal,1,groupTotal,5); sheet.getCell(groupTotal,1).value=`공급가액 (${group.systemQuantity ?? "수량 확인 필요"}대)`; sheet.getCell(groupTotal,6).value={formula:`IF(OR(F${subtotal}="",E4="",F${missing}>0),"",ROUND(F${subtotal}*E4/1.1,0))`};
    sheet.mergeCells(vat,1,vat,5); sheet.getCell(vat,1).value="부가세"; sheet.getCell(vat,6).value={formula:`IF(F${groupTotal}="","",F${subtotal}*E4-F${groupTotal})`};
    sheet.mergeCells(grand,1,grand,5); sheet.getCell(grand,1).value="사양별 합계 (부가세 포함)"; sheet.getCell(grand,6).value={formula:`IF(OR(F${groupTotal}="",F${vat}=""),"",F${groupTotal}+F${vat})`};
    const missingFormula=rows.map((item,index)=>(item.requirement || requiredComputerCategories.has(item.category))?`IF(OR(B${start+index}="",C${start+index}="",D${start+index}="",E${start+index}=""),1,0)`:null).filter(Boolean).join("+")||"0";
    sheet.getCell(missing,1).value="미확인 필수 모델/단가/수량"; sheet.getCell(missing,6).value={formula:missingFormula};
    const partial=missing+1; sheet.mergeCells(partial,1,partial,5); sheet.getCell(partial,1).value="참고: 단가가 확인된 품목만 더한 1대당 금액"; sheet.getCell(partial,6).value={formula:`SUM(F${start}:F${end})`}; sheet.getCell(partial,6).numFmt=moneyFormat;
    for(let r=start;r<=end;r++){sheet.getCell(r,4).numFmt=moneyFormat;sheet.getCell(r,5).numFmt="0.##";sheet.getCell(r,6).numFmt=moneyFormat;sheet.getCell(r,4).font={color:{argb:"FF0066CC"}};sheet.getCell(r,4).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFEAF3FF"}};const unresolved=(sheet.getCell(r,2).value||requiredComputerCategories.has(sheet.getCell(r,1).value))&&(!sheet.getCell(r,3).value||sheet.getCell(r,4).value==null||sheet.getCell(r,5).value==null);if(unresolved)for(let c=1;c<=8;c++){sheet.getCell(r,c).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFFCE8E6"}};sheet.getCell(r,c).font={...(sheet.getCell(r,c).font||{}),color:{argb:"FFB33A2B"}};}for(let c=1;c<=8;c++)sheet.getCell(r,c).border={bottom:{style:"thin",color:{argb:"FFD9E0DB"}}};}
    for(let r=subtotal;r<=grand+1;r++){sheet.getCell(r,1).font={bold:true};sheet.getCell(r,6).font={bold:true};sheet.getCell(r,1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFF0F3EF"}};sheet.getCell(r,6).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFFFF4D6"}};sheet.getCell(r,6).numFmt=r===grand+1?"0":moneyFormat;}
    sheet.autoFilter={from:{row:9,column:1},to:{row:end,column:8}}; sheet.pageSetup={orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:0};
    detailRefs.push({ group, sheetName, subtotal, groupTotal, vat, grand, missing });
  }

  detailRefs.forEach((ref,index)=>{const r=10+index;const q=`'${ref.sheetName.replace(/'/g,"''")}'`;const description=ref.group.items.some(isCompleteProductSearchItem)?"완제품 모델 1종":`${ref.group.items.length}개 구성 부품`;summary.getRow(r).values=[ref.group.name,description,{formula:`${q}!F${ref.subtotal}`},{formula:`${q}!E4`},{formula:`${q}!F${ref.groupTotal}`},{formula:`${q}!F${ref.vat}`},{formula:`${q}!F${ref.grand}`},{formula:`${q}!F${ref.missing}`}];summary.getRow(r).height=30;});
  const summaryStart=10; const summaryEnd=Math.max(summaryStart,summaryStart+detailRefs.length-1); const totalRow=summaryEnd+2;
  const totalsReady=`AND(SUM(H${summaryStart}:H${summaryEnd})=0,COUNT(G${summaryStart}:G${summaryEnd})=${detailRefs.length})`;
  summary.mergeCells(totalRow,1,totalRow,4); summary.getCell(totalRow,1).value="전체 공급가액"; summary.getCell(totalRow,5).value={formula:`IF(${totalsReady},SUM(E${summaryStart}:E${summaryEnd}),"")`};
  summary.mergeCells(totalRow+1,1,totalRow+1,4); summary.getCell(totalRow+1,1).value="전체 부가세"; summary.getCell(totalRow+1,6).value={formula:`IF(${totalsReady},SUM(F${summaryStart}:F${summaryEnd}),"")`};
  summary.mergeCells(totalRow+2,1,totalRow+2,4); summary.getCell(totalRow+2,1).value="전체 견적 합계 (부가세 포함)"; summary.getCell(totalRow+2,7).value={formula:`IF(${totalsReady},SUM(G${summaryStart}:G${summaryEnd}),"")`};
  summary.mergeCells(totalRow+3,1,totalRow+3,4); summary.getCell(totalRow+3,1).value="예상매출(목표마진)"; summary.getCell(totalRow+3,7).value={formula:`IF(OR(G${totalRow+2}="",E6>=100%),"",G${totalRow+2}/(1-E6))`};
  summary.mergeCells(totalRow+4,1,totalRow+4,4); summary.getCell(totalRow+4,1).value="예산대비 여유"; summary.getCell(totalRow+4,7).value={formula:`IF(OR(B6="",G${totalRow+3}=""),"",B6-G${totalRow+3})`};
  for(let r=summaryStart;r<=summaryEnd;r++){for(const c of [3,5,6,7])summary.getCell(r,c).numFmt=moneyFormat;summary.getCell(r,4).numFmt="0";summary.getCell(r,8).numFmt="0";}
  for(let r=totalRow;r<=totalRow+4;r++){for(let c=1;c<=8;c++){summary.getCell(r,c).font={bold:true};summary.getCell(r,c).fill={type:"pattern",pattern:"solid",fgColor:{argb:c>=5?"FFFFF4D6":"FFF0F3EF"}};}for(const c of [5,6,7])summary.getCell(r,c).numFmt=moneyFormat;}
  summary.autoFilter={from:{row:9,column:1},to:{row:summaryEnd,column:8}}; summary.pageSetup={orientation:"landscape",fitToPage:true,fitToWidth:1,fitToHeight:1};

  addSpecificationSheet(workbook, report.configuration);
  addCandidateSheet(workbook, report.configuration);

  const notes=workbook.addWorksheet("검토사항",{views:[{showGridLines:false,state:"frozen",ySplit:1}]});notes.columns=[{width:16},{width:110}];notes.addRow(["구분","내용"]);styleHeader(notes.getRow(1));
  report.qualificationReview.forEach((v)=>notes.addRow(["자격·인증",v]));report.quoteAudit?.forEach((v)=>notes.addRow([`견적검증/${v.severity === "blocking" ? "필수" : "확인"}`,v.message]));report.risks.forEach((v)=>notes.addRow(["리스크",v]));report.checklist.forEach((v)=>notes.addRow(["체크리스트",`□ ${v}`]));extraction.uncertainties?.forEach((v)=>notes.addRow(["불확실성",v]));report.configuration.filter((v)=>v.evidence || v.evidenceLocations?.length).forEach((v)=>notes.addRow(["원문근거",`${v.specificationGroup || "공통"} · ${v.category}: ${v.evidence || ""}${v.evidenceLocations?.length ? ` (${v.evidenceLocations.join(", ")})` : ""}`]));notes.eachRow((row,index)=>{row.alignment={vertical:"top",wrapText:true};if(index>1)row.height=35;});
  return workbook.xlsx.writeBuffer();
}
