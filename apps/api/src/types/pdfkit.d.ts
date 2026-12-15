declare module 'pdfkit' {
  class PDFDocument {
    constructor(options?: any);
    page: any;
    [key: string]: any;
  }
  export = PDFDocument;
}
