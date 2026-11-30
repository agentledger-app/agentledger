import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";

export function markdownToPdf(title: string, markdown: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 56, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const logo = path.join(process.cwd(), "public/brand/logo-mark.png");
    const y = doc.y;
    if (fs.existsSync(logo)) doc.image(logo, doc.x, y, { width: 28, height: 28 });
    doc.fillColor("#0F172A").fontSize(16).text("AgentLedger", doc.x + (fs.existsSync(logo) ? 36 : 0), y + 6);
    doc.y = y + 40;
    doc.fillColor("#141210").fontSize(18).text(title, { paragraphGap: 8 });
    doc.moveDown(0.4);
    for (const line of markdown.split("\n")) {
      const trimmed = line.trimEnd();
      if (!trimmed) {
        doc.moveDown(0.3);
        continue;
      }
      if (trimmed === "AgentLedger" || trimmed.startsWith("# ")) continue;
      if (trimmed.startsWith("## ")) {
        doc.moveDown(0.4).fontSize(13).text(trimmed.replace(/^#+\s/, ""), { paragraphGap: 4 });
        doc.fontSize(10);
        continue;
      }
      doc.fontSize(10).text(trimmed.replace(/\*\*/g, ""), { paragraphGap: 2 });
    }
    doc.end();
  });
}
