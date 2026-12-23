/** Lo que se usa de gifenc (no trae tipos). */
declare module 'gifenc' {
  export function GIFEncoder(): {
    writeFrame(index: Uint8Array, w: number, h: number, o: { palette: number[][]; delay: number }): void;
    finish(): void;
    bytes(): Uint8Array;
  };
  export function quantize(rgba: Uint8ClampedArray, colores: number): number[][];
  export function applyPalette(rgba: Uint8ClampedArray, paleta: number[][]): Uint8Array;
}
