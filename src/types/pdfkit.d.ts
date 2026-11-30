declare module "pdfkit" {
  import { Readable } from "stream";

  class PDFDocument extends Readable {
    constructor(options?: { margin?: number; size?: string });
    x: number;
    y: number;
    fillColor(color: string): this;
    image(src: string, x?: number, y?: number, options?: { width?: number; height?: number }): this;
    fontSize(size: number): this;
    text(text: string, x?: number, y?: number, options?: Record<string, unknown>): this;
    text(text: string, options?: Record<string, unknown>): this;
    moveDown(lines?: number): this;
    end(): void;
  }

  export default PDFDocument;
}
