/** Read a barcode from a photo. The reader (and its engine) is bundled with MA, so nothing is downloaded from elsewhere. */
import { BarcodeDetector, prepareZXingModule } from 'barcode-detector/ponyfill';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } });

export async function readBarcode(file: Blob): Promise<string | null> {
  const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
  const image = await createImageBitmap(file);
  try {
    const found = await detector.detect(image);
    return found[0]?.rawValue ?? null;
  } finally {
    image.close();
  }
}
