declare module "heic-decode" {
  type Size = { width: number; height: number };
  type Photo = Size & { decode(): Promise<Size & { data: Uint8ClampedArray<ArrayBuffer> }> };
  const decode: {
    all(options: { buffer: Uint8Array }): Promise<Photo[] & { dispose(): void }>;
  };
  export default decode;
}
