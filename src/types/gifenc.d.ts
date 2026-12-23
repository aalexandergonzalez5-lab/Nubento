/** Lo que se usa de gifenc (no trae tipos). */
declare module 'gifenc' {
  export function GIFEncoder(o?: { initialCapacity?: number; auto?: boolean }): {
    writeHeader(): void;
    writeFrame(index: Uint8Array, w: number, h: number, o: { palette: number[][]; delay: number; first?: boolean }): void;
    finish(): void;
    bytes(): Uint8Array<ArrayBuffer>;
  };
  export function quantize(rgba: Uint8ClampedArray, colores: number): number[][];
  export function applyPalette(rgba: Uint8ClampedArray, paleta: number[][]): Uint8Array;
}
