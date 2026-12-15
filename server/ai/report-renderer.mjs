/** Restrained blue/white report layouts. All content and figure evidence is supplied by the caller. */
import { existsSync } from 'node:fs';
const BLUE = '#315EAD', INK = '#172C48', MUTED = '#53657D', LINE = '#DCE4EE', PALE = '#F5F7FB';
// Some installed CJK fonts lack superscript glyphs; preserve the exponent in readable ASCII notation.
const pdfText = value => String(value).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, run => '^'+[...run].map(char => ({'⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9','⁻':'-','⁺':'+'}[char])).join(''));
export const reportFont = () => [process.env.AI_PDF_FONT_PATH,'C:/Windows/Fonts/simhei.ttf','/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'].find(file => file && existsSync(file));
const fontFamily = font => font.endsWith('wqy-zenhei.ttc') ? 'WenQuanYiZenHei' : font.endsWith('NotoSansCJK-Regular.ttc') ? 'NotoSansCJKsc-Regular' : undefined;
// A report can reorder methods or omit unreadable images. Keep the reference
// used in the original selection even when the PDF has a different figure order.
const figureCaption = (image, index) => {
  const label = image.selectionNumber ? '选图 ' + image.selectionNumber : '图 ' + index;
  const date = image.date ? '（' + image.date + '）' : '';
  return label + '  ' + (image.title || image.id) + date + '　·　登记类型 ' + (image.registeredType || '未提供');
};
export async function renderProductPdf(report) {
  const { default: PDFDocument } = await import('pdfkit');
  const font = reportFont();
  if (!font) throw new Error('产品分析报告需要中文字体，请配置 AI_PDF_FONT_PATH');
  const doc = new PDFDocument({size:'A4',margins:{top:54,left:54,right:54,bottom:60},bufferPages:true,info:{Title:report.title,Author:'广俊塑料科技 · AI辅助分析'}});
  const result = new Promise((resolve,reject) => { const chunks=[]; doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject); });
  const left=54, width=doc.page.width-108, bottom=()=>doc.page.height-66;
  const fontAt=(size=11,color=INK)=>doc.font(font,fontFamily(font)).fontSize(size).fillColor(color);
  const composition = report.sections.some(section => section.kind === 'composition');
  const page=()=>{doc.addPage();doc.y=54;};
  const ensure=height=>{if(doc.y+height>bottom())page();};
  const rule=()=>{doc.moveTo(left,doc.y).lineTo(left+width,doc.y).lineWidth(.6).strokeColor(LINE).stroke();doc.y+=composition?9:14;};
  const paragraph=(value,size=11,color=INK)=>{
    for(const part of pdfText(value).split('\n')) {
      fontAt(size,color);
      const height=doc.heightOfString(part || ' ',{width,lineGap:4});
      ensure(Math.min(height+8,100));
      // PDFKit flows long paragraphs naturally within the reserved footer area.
      fontAt(size,color).text(part || ' ',left,doc.y,{width,lineGap:4,paragraphGap:composition?2:4});doc.y+=composition?3:6;
    }
  };
  const heading=(number,title)=>{
    ensure(80);
    const y=doc.y;
    doc.rect(left,y,27,25).fill(BLUE);
    fontAt(10,'#FFFFFF').text(number,left+3,y+6,{width:21,align:'center',lineBreak:false});
    fontAt(17).text(title,left+39,y+1,{width:width-39,lineGap:3});doc.y=composition?Math.max(doc.y+8,y+32):Math.max(doc.y+12,y+39);rule();
  };
  const take=(text,columnWidth,maxHeight,size)=>{
    if(!text)return '';
    fontAt(size);
    if(doc.heightOfString(text,{width:columnWidth,lineGap:3})<=maxHeight)return text;
    let lo=1,hi=text.length;
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(doc.heightOfString(text.slice(0,mid),{width:columnWidth,lineGap:3})<=maxHeight)lo=mid;else hi=mid-1;}
    // Never split a UTF-16 surrogate pair at a page/row boundary.
    if(lo<text.length && /[\uD800-\uDBFF]/.test(text[lo-1]))lo--;
    return text.slice(0,Math.max(lo,1));
  };
  const table=(rawColumns,rawRows)=>{
    const columns=rawColumns.map(pdfText),rows=rawRows.map(row=>row.map(pdfText));
    const weights=columns.map((column,index)=>Math.min(2.5,Math.max(1,Math.sqrt(Math.max(column.length,...rows.map(row=>Math.min(row[index].length,100)))/6))));
    const sizes=weights.map(weight=>width*weight/weights.reduce((a,b)=>a+b,0)),size=10;
    let stripe=0;
    const draw=(cells,header=false)=>{
      fontAt(size);
      const textOptions=sizes.map(size=>({width:size-16,lineGap:3,align:'center'}));
      const cellHeights=cells.map((cell,index)=>doc.heightOfString(cell || ' ',textOptions[index]));
      const height=Math.max(24,Math.max(...cellHeights)+(composition?11:14));
      const y=doc.y;
      if(header)doc.rect(left,y,width,height).fill(BLUE);
      else doc.rect(left,y,width,height).fill(stripe++%2===0?PALE:'#FFFFFF');
      let x=left;
      cells.forEach((cell,index)=>{
        fontAt(size,header?'#FFFFFF':INK).text(cell || ' ',x+8,y+(height-cellHeights[index])/2,textOptions[index]);
        x+=sizes[index];
      });
      doc.moveTo(left,y+height).lineTo(left+width,y+height).lineWidth(.5).strokeColor(LINE).stroke();doc.y=y+height;
    };
    const header=()=>{ensure(80);draw(columns,true);};
    header();
    for(const row of rows){
      fontAt(size);
      const naturalHeight=Math.max(24,...row.map((cell,index)=>doc.heightOfString(cell || ' ',{width:sizes[index]-16,lineGap:3})+14));
      // Keep an ordinary row whole; split only rows taller than the full body area.
      if(naturalHeight>bottom()-doc.y && naturalHeight<bottom()-130){page();header();}
      let pending=[...row],first=true;
      while(first||pending.some(Boolean)){
        first=false;
        if(bottom()-doc.y<48){page();header();}
        const cap=bottom()-doc.y;
        const chunk=pending.map((cell,index)=>take(cell,sizes[index]-16,cap-16,size));
        draw(chunk);
        pending=pending.map((cell,index)=>cell.slice(chunk[index].length));
      }
    }
    doc.y+=composition?10:16;
  };
  try {
    fontAt(9,BLUE).text('广俊塑料科技  /  AI 辅助分析',left,doc.y,{width});doc.y+=18;
    fontAt(28).text(report.title,left,doc.y,{width,lineGap:5});doc.y+=12;
    if(report.sampleName)paragraph(report.sampleName,12,MUTED);
    paragraph(`生成日期　${report.generatedDate}   ·   ${composition?'材料组成分析':'产品分析'}`,9,MUTED);rule();
    if(report.metadata.length)table(['样品与测试信息','已知内容'],report.metadata.map(item=>[item.label,item.value]));
    if(report.summary){fontAt(14,BLUE).text('结论摘要',left,doc.y,{width});doc.y+=10;paragraph(report.summary);rule();}
    // Keep conclusions and sources with the text when a separate gallery follows.
    const appendix = report.sections.at(-1)?.kind === 'spectra' ? report.sections.at(-1) : null;
    const sectionNumber = (section,index) => String(index+(section === appendix ? 2 : 1)).padStart(2,'0');
    const closing = number => {
      if(composition)ensure(145);
      heading(String(number).padStart(2,'0'),'判定边界与后续建议');
      report.limitations.forEach((item,index)=>paragraph(`${index+1}. ${item}`,10,MUTED));
      if(report.sources.length){ensure(composition?50:70);paragraph('数据与证据来源',12,BLUE);report.sources.forEach(item=>paragraph(item,9,MUTED));}
    };
    if(report.sections.length>=6){paragraph('分析内容',12,BLUE);paragraph(report.sections.map((section,index)=>`${sectionNumber(section,index)}  ${section.title}`).join('  /  '),9,MUTED);}
    let figureNumber=0;
    for(const [index,section] of report.sections.entries()){
      if(section === appendix)closing(index+1);
      doc.y+=composition?5:10;
      ensure(section.figures.length ? (composition?330:370) : section.table ? 170 : section.findings.length ? 120 : 95);
      heading(sectionNumber(section,index),pdfText(section.title));
      if(section.description)paragraph(section.description,10,MUTED);
      for(const figure of section.figures){
        const image=doc.openImage(figure.data);
        const maxHeight=280,ratio=Math.min(width/image.width,maxHeight/image.height);
        const w=image.width*ratio,h=image.height*ratio;
        const caption=figureCaption(figure, ++figureNumber);
        const captionHeight=fontAt(9).heightOfString(pdfText(caption),{width,lineGap:4});
        ensure(h+captionHeight+22);
        doc.image(figure.data,left+(width-w)/2,doc.y,{width:w,height:h});doc.y+=h+(composition?4:9);
        paragraph(caption,9,MUTED);
      }
      if(section.table)table(section.table.columns,section.table.rows);
      for(const finding of section.findings){
        if(composition && finding.label && finding.label.length <= 12 && !finding.text.includes('\n')) {
          const label=pdfText(finding.label)+'　', text=pdfText(finding.text);
          const options={width,lineGap:4};
          ensure(Math.min(100,fontAt(11).heightOfString(label+text,options)+7));
          fontAt(11,BLUE).text(label,left,doc.y,{...options,continued:true}).fillColor(INK).text(text,options);
          doc.y+=6;
          continue;
        }
        ensure(55);
        if(finding.label){fontAt(11,BLUE).text(finding.label,left,doc.y,{width});doc.y+=composition?3:5;}
        paragraph(finding.text);
      }
      doc.y+=composition?6:12;
    }
    if(!appendix)closing(report.sections.length+1);
    const range=doc.bufferedPageRange();
    for(let index=range.start;index<range.start+range.count;index++){
      doc.switchToPage(index);
      const y=doc.page.height-40;
      doc.moveTo(left,y-10).lineTo(left+width,y-10).lineWidth(.5).strokeColor(LINE).stroke();
      fontAt(8,MUTED).text('AI 辅助分析 · 非认证报告',left,y,{lineBreak:false});
      fontAt(8,MUTED).text(`${index+1} / ${range.count}`,left+width-45,y,{lineBreak:false});
    }
    doc.end();
  }catch(error){doc.destroy(error);}
  return result;
}
export async function renderProductDocx(report) {
  const {Document,Packer,Paragraph,TextRun,Table,TableRow,TableCell,WidthType,HeadingLevel,Header,Footer,PageNumber,ImageRun,AlignmentType,VerticalAlignTable}=await import('docx');
  const children=[];
  const p=(text,options={})=>new Paragraph({spacing:{after:140,line:320},...options,children:[new TextRun({text,font:'Microsoft YaHei',size:22,color:INK.slice(1)})]});
  const heading=(text)=>new Paragraph({text,heading:HeadingLevel.HEADING_1,keepNext:true,spacing:{before:280,after:180}});
  const table=(columns,rows)=>new Table({width:{size:100,type:WidthType.PERCENTAGE},rows:[columns,...rows].map((row,index)=>new TableRow({
    tableHeader:index===0,
    children:row.map(text=>new TableCell({
      verticalAlign:VerticalAlignTable.CENTER,
      shading:{fill:index===0?BLUE.slice(1):'F5F7FB'},margins:{top:100,bottom:100,left:100,right:100},
      children:[new Paragraph({alignment:AlignmentType.CENTER,children:[new TextRun({text,font:'Microsoft YaHei',size:20,color:index===0?'FFFFFF':INK.slice(1),bold:index===0})]})],
    })),
  }))});
  children.push(new Paragraph({text:report.title,heading:HeadingLevel.TITLE}),p(report.sampleName || '产品分析报告'),p(`生成日期：${report.generatedDate}`));
  if(report.metadata.length)children.push(table(['样品与测试信息','已知内容'],report.metadata.map(item=>[item.label,item.value])));
  if(report.summary)children.push(heading('结论摘要'),p(report.summary));
  let figureIndex=0;
  // Reuse the PDF library's bounded PNG/JPEG size decoder, without reading any file paths.
  const {default:PDFDocument}=await import('pdfkit');
  const measurer=new PDFDocument({autoFirstPage:false});measurer.resume();
  try {
    for(const [index,section] of report.sections.entries()){
      children.push(heading(`${String(index+1).padStart(2,'0')}  ${section.title}`));
      if(section.description)children.push(p(section.description));
      for(const figure of section.figures){
        const image=measurer.openImage(figure.data),ratio=Math.min(640/image.width,340/image.height);
        children.push(new Paragraph({children:[new ImageRun({type:figure.mimeType==='image/png'?'png':'jpg',data:figure.data,transformation:{width:Math.round(image.width*ratio),height:Math.round(image.height*ratio)}})]}),p(figureCaption(figure, ++figureIndex)));
      }
      if(section.table)children.push(table(section.table.columns,section.table.rows));
      for(const finding of section.findings){if(finding.label)children.push(new Paragraph({text:finding.label,heading:HeadingLevel.HEADING_2,keepNext:true}));children.push(p(finding.text));}
    }
  }finally{measurer.end();}
  children.push(heading('判定边界与后续建议'),...report.limitations.map(item=>p(item)));
  if(report.sources.length)children.push(heading('数据与证据来源'),...report.sources.map(item=>p(item)));
  return Packer.toBuffer(new Document({title:report.title,creator:'广俊塑料科技 · AI辅助分析',styles:{default:{document:{run:{font:'Microsoft YaHei',size:22,color:INK.slice(1)}}}},sections:[{properties:{page:{size:{width:11906,height:16838},margin:{top:1080,bottom:1080,left:1080,right:1080}}},headers:{default:new Header({children:[p('广俊塑料科技 / 产品分析报告')]})},footers:{default:new Footer({children:[new Paragraph({children:[new TextRun('AI 辅助分析 · 非认证报告   '),new TextRun({children:[PageNumber.CURRENT]})]})]})},children}]}));
}
