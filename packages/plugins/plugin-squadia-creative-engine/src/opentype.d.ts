declare module "opentype.js" {
  export interface OpenTypeGlyph {
    index: number;
    advanceWidth?: number;
  }
  export interface OpenTypeFont {
    names: Record<string, Record<string, string>>;
    unitsPerEm: number;
    ascender: number;
    descender: number;
    numGlyphs: number;
    tables: Record<string, unknown>;
    charToGlyph(char: string): OpenTypeGlyph;
    stringToGlyphs(text: string): OpenTypeGlyph[];
    getAdvanceWidth(text: string, fontSize: number, options?: { kerning?: boolean }): number;
    getKerningValue(left: OpenTypeGlyph, right: OpenTypeGlyph): number;
  }
  const opentype: { parse(buffer: ArrayBuffer): OpenTypeFont };
  export default opentype;
}
