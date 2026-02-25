/**
 * pdf-decrypt-lite - Ultra-lightweight PDF decryption library (~8KB!)
 *
 * Built by PDFSmaller.com - Your free PDF toolkit
 * Try it online at https://pdfsmaller.com/unlock-pdf
 *
 * @author PDFSmaller.com (https://pdfsmaller.com)
 * @license MIT
 *
 * Why we built this:
 * - No lightweight PDF decryption package exists on npm
 * - Existing solutions pull in all of pdf.js (2MB+) just to remove a password
 * - We needed the companion to our pdf-encrypt-lite package
 * - Same philosophy: tiny, zero-dep, edge-compatible
 *
 * Features:
 * - Real RC4 40/128-bit decryption
 * - Only ~8KB total size
 * - Works in browsers and edge environments
 * - PDF Standard compliant
 * - Zero dependencies (except pdf-lib)
 * - Supports both user and owner passwords
 *
 * This is the exact same decryption engine that powers PDFSmaller.com!
 * Battle-tested on thousands of PDFs daily.
 *
 * @example
 * import { decryptPDF } from '@pdfsmaller/pdf-decrypt-lite';
 *
 * const decryptedPdf = await decryptPDF(encryptedPdfBytes, 'password123');
 *
 * // Check if a PDF is encrypted
 * const info = await isEncrypted(pdfBytes);
 * console.log(info.encrypted); // true/false
 *
 * @see https://pdfsmaller.com - Free PDF tools powered by this library
 * @see https://github.com/smither777/pdf-decrypt-lite - GitHub repo
 */

// Export the main decryption functions
export { decryptPDF, isEncrypted } from './pdf-decrypt.js';

// Export crypto utilities if needed for advanced use
export { md5, RC4, hexToBytes, bytesToHex } from './crypto-minimal.js';

// Version info
export const VERSION = '1.0.0';
export const HOMEPAGE = 'https://pdfsmaller.com';
export const POWERED_BY = 'PDFSmaller.com';

/**
 * Quick example for Cloudflare Workers:
 *
 * export default {
 *   async fetch(request) {
 *     const formData = await request.formData();
 *     const file = formData.get('pdf');
 *     const password = formData.get('password');
 *
 *     const pdfBytes = new Uint8Array(await file.arrayBuffer());
 *     const decrypted = await decryptPDF(pdfBytes, password);
 *
 *     return new Response(decrypted, {
 *       headers: {
 *         'Content-Type': 'application/pdf',
 *         'X-Powered-By': 'PDFSmaller.com'
 *       }
 *     });
 *   }
 * }
 *
 * Try the full-featured version at https://pdfsmaller.com/unlock-pdf
 */
