/**
 * pdf-decrypt-lite - Ultra-lightweight PDF decryption library
 * Powers PDFSmaller.com's PDF unlock tool
 *
 * @author PDFSmaller.com (https://pdfsmaller.com)
 * @license MIT
 * @see https://pdfsmaller.com/unlock-pdf - Try it online!
 *
 * Companion to @pdfsmaller/pdf-encrypt-lite — same crypto, reverse direction.
 * Implements PDF Standard Security Handler decryption (Algorithms 2, 4-7 from PDF spec)
 *
 * Total size with crypto: ~8KB — when others pull in all of pdf.js!
 * Battle-tested on thousands of PDFs at PDFSmaller.com
 */

import { PDFDocument, PDFName, PDFHexString, PDFString, PDFDict, PDFArray, PDFRawStream, PDFNumber, PDFRef } from 'pdf-lib';
import { md5, RC4, hexToBytes, bytesToHex } from './crypto-minimal.js';

// Standard PDF padding string (from PDF specification)
const PADDING = new Uint8Array([
  0x28, 0xBF, 0x4E, 0x5E, 0x4E, 0x75, 0x8A, 0x41,
  0x64, 0x00, 0x4E, 0x56, 0xFF, 0xFA, 0x01, 0x08,
  0x2E, 0x2E, 0x00, 0xB6, 0xD0, 0x68, 0x3E, 0x80,
  0x2F, 0x0C, 0xA9, 0xFE, 0x64, 0x53, 0x69, 0x7A
]);

/**
 * Pad or truncate password according to PDF spec
 */
function padPassword(password) {
  const pwdBytes = typeof password === 'string' ? new TextEncoder().encode(password) : password;
  const padded = new Uint8Array(32);

  if (pwdBytes.length >= 32) {
    padded.set(pwdBytes.slice(0, 32));
  } else {
    padded.set(pwdBytes);
    padded.set(PADDING.slice(0, 32 - pwdBytes.length), pwdBytes.length);
  }

  return padded;
}

/**
 * Compute encryption key (Algorithm 2 from PDF spec)
 * Works for both Rev 2 (RC4-40) and Rev 3 (RC4-128)
 */
function computeEncryptionKey(password, ownerKey, permissions, fileId, revision, keyLength) {
  const paddedPwd = padPassword(password);

  const hashInput = new Uint8Array(
    paddedPwd.length +
    ownerKey.length +
    4 + // permissions
    fileId.length
  );

  let offset = 0;
  hashInput.set(paddedPwd, offset);
  offset += paddedPwd.length;

  hashInput.set(ownerKey, offset);
  offset += ownerKey.length;

  // Add permissions (low-order byte first)
  hashInput[offset++] = permissions & 0xFF;
  hashInput[offset++] = (permissions >> 8) & 0xFF;
  hashInput[offset++] = (permissions >> 16) & 0xFF;
  hashInput[offset++] = (permissions >> 24) & 0xFF;

  hashInput.set(fileId, offset);

  let hash = md5(hashInput);

  // For Rev 3+, do 50 additional MD5 iterations
  if (revision >= 3) {
    const n = keyLength;
    for (let i = 0; i < 50; i++) {
      hash = md5(hash.slice(0, n));
    }
  }

  return hash.slice(0, keyLength);
}

/**
 * Validate user password — Algorithm 4 (Rev 2) / Algorithm 5 (Rev 3)
 * Returns the encryption key if valid, null if invalid
 */
function validateUserPassword(password, encryptParams) {
  const { ownerKey, userKey, permissions, fileId, revision, keyLength } = encryptParams;

  const encryptionKey = computeEncryptionKey(password, ownerKey, permissions, fileId, revision, keyLength);

  if (revision === 2) {
    // Algorithm 4: RC4 encrypt the padding with the key, compare to /U
    const rc4 = new RC4(encryptionKey);
    const computed = rc4.process(new Uint8Array(PADDING));

    if (arraysEqual(computed, userKey)) {
      return encryptionKey;
    }
  } else {
    // Algorithm 5 (Rev 3):
    // 1. MD5(PADDING + fileId)
    const hashInput = new Uint8Array(PADDING.length + fileId.length);
    hashInput.set(PADDING);
    hashInput.set(fileId, PADDING.length);
    const hash = md5(hashInput);

    // 2. RC4 encrypt with key, then 19 more iterations with key XOR i
    let result = new RC4(encryptionKey).process(hash);
    for (let i = 1; i <= 19; i++) {
      const iterKey = new Uint8Array(encryptionKey.length);
      for (let j = 0; j < encryptionKey.length; j++) {
        iterKey[j] = encryptionKey[j] ^ i;
      }
      result = new RC4(iterKey).process(result);
    }

    // 3. Compare first 16 bytes with stored /U
    if (arraysEqual(result.slice(0, 16), userKey.slice(0, 16))) {
      return encryptionKey;
    }
  }

  return null;
}

/**
 * Validate owner password — Algorithm 7 (Rev 3) / simplified for Rev 2
 * Recovers the user password from the owner password, then validates as user
 * Returns the encryption key if valid, null if invalid
 */
function validateOwnerPassword(ownerPassword, encryptParams) {
  const { ownerKey, revision, keyLength } = encryptParams;

  // Step 1: Pad the owner password
  const paddedOwner = padPassword(ownerPassword);

  // Step 2: MD5 hash
  let hash = md5(paddedOwner);

  // Step 3: For Rev 3+, 50 additional MD5 iterations
  if (revision >= 3) {
    for (let i = 0; i < 50; i++) {
      hash = md5(hash);
    }
  }

  const ownerDecryptKey = hash.slice(0, keyLength);

  // Step 4: Decrypt /O to recover user password
  let recoveredUserPwd;

  if (revision === 2) {
    // Simple RC4 decrypt
    const rc4 = new RC4(ownerDecryptKey);
    recoveredUserPwd = rc4.process(new Uint8Array(ownerKey));
  } else {
    // Rev 3: Reverse the 20-iteration RC4 (i = 19 → 0)
    let result = new Uint8Array(ownerKey);
    for (let i = 19; i >= 0; i--) {
      const iterKey = new Uint8Array(ownerDecryptKey.length);
      for (let j = 0; j < ownerDecryptKey.length; j++) {
        iterKey[j] = ownerDecryptKey[j] ^ i;
      }
      result = new RC4(iterKey).process(result);
    }
    recoveredUserPwd = result;
  }

  // Step 5: Use recovered user password to validate
  return validateUserPassword(recoveredUserPwd, encryptParams);
}

/**
 * Compare two Uint8Arrays for equality
 */
function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Extract bytes from a PDF string value (handles both hex and literal strings)
 */
function extractBytes(pdfObj) {
  if (!pdfObj) return null;

  if (pdfObj instanceof PDFHexString) {
    return hexToBytes(pdfObj.asString());
  }

  if (pdfObj instanceof PDFString) {
    return pdfObj.asBytes();
  }

  // Handle raw string representation (fallback)
  const str = pdfObj.toString();
  if (str.startsWith('<') && str.endsWith('>')) {
    return hexToBytes(str.slice(1, -1));
  }

  return null;
}

/**
 * Read the encryption parameters from a PDF's trailer
 */
function readEncryptParams(context) {
  const trailer = context.trailerInfo;

  // Get /Encrypt reference
  const encryptRef = trailer.Encrypt;
  if (!encryptRef) {
    return null;
  }

  // Resolve the encrypt dictionary
  let encryptDict;
  if (encryptRef instanceof PDFRef) {
    encryptDict = context.lookup(encryptRef);
  } else if (encryptRef instanceof PDFDict) {
    encryptDict = encryptRef;
  } else {
    return null;
  }

  if (!encryptDict || !(encryptDict instanceof PDFDict)) {
    return null;
  }

  // Read encryption parameters
  const V = encryptDict.get(PDFName.of('V'));
  const R = encryptDict.get(PDFName.of('R'));
  const Length = encryptDict.get(PDFName.of('Length'));
  const P = encryptDict.get(PDFName.of('P'));
  const O = encryptDict.get(PDFName.of('O'));
  const U = encryptDict.get(PDFName.of('U'));

  const version = V ? (typeof V.asNumber === 'function' ? V.asNumber() : Number(V.toString())) : 0;
  const revision = R ? (typeof R.asNumber === 'function' ? R.asNumber() : Number(R.toString())) : 0;

  // Validate supported encryption
  if (version > 3 || revision > 4) {
    throw new Error(
      `Unsupported encryption: V=${version}, R=${revision}. ` +
      `pdf-decrypt-lite supports RC4 encryption (V=1-2, R=2-3). ` +
      `AES encryption (V=4+) is not yet supported.`
    );
  }

  // Key length: Rev 2 = 40-bit (5 bytes), Rev 3 = 128-bit (16 bytes)
  let keyLengthBits = Length ? (typeof Length.asNumber === 'function' ? Length.asNumber() : Number(Length.toString())) : 40;
  if (revision >= 3 && !Length) keyLengthBits = 128;
  const keyLength = keyLengthBits / 8;

  // Extract O and U values
  const ownerKey = extractBytes(O);
  const userKey = extractBytes(U);

  if (!ownerKey || !userKey) {
    throw new Error('Could not read /O or /U values from encryption dictionary');
  }

  // Extract permissions (signed 32-bit integer)
  const permissions = P ? (typeof P.asNumber === 'function' ? P.asNumber() : Number(P.toString())) : 0;

  // Extract file ID
  let fileId = new Uint8Array(0);
  const idArray = trailer.ID;

  if (idArray) {
    if (Array.isArray(idArray) && idArray.length > 0) {
      fileId = extractBytes(idArray[0]) || new Uint8Array(0);
    } else if (idArray instanceof PDFArray) {
      const firstId = idArray.lookup(0);
      fileId = extractBytes(firstId) || new Uint8Array(0);
    }
  }

  return {
    version,
    revision,
    keyLength,
    ownerKey,
    userKey,
    permissions,
    fileId,
    encryptRef,
    encryptDict
  };
}

/**
 * Decrypt data for a specific object (identical to encryption — RC4 is symmetric)
 */
function decryptObject(data, objectNum, generationNum, encryptionKey) {
  // Create object-specific key
  const keyInput = new Uint8Array(encryptionKey.length + 5);
  keyInput.set(encryptionKey);

  // Add object number (low byte first)
  keyInput[encryptionKey.length] = objectNum & 0xFF;
  keyInput[encryptionKey.length + 1] = (objectNum >> 8) & 0xFF;
  keyInput[encryptionKey.length + 2] = (objectNum >> 16) & 0xFF;

  // Add generation number (low byte first)
  keyInput[encryptionKey.length + 3] = generationNum & 0xFF;
  keyInput[encryptionKey.length + 4] = (generationNum >> 8) & 0xFF;

  // Hash to get object key
  const objectKey = md5(keyInput);

  // Use up to 16 bytes of the hash as the key
  const rc4 = new RC4(objectKey.slice(0, Math.min(encryptionKey.length + 5, 16)));

  return rc4.process(data);
}

/**
 * Recursively decrypt strings in a PDF object
 */
function decryptStringsInObject(obj, objectNum, generationNum, encryptionKey) {
  if (!obj) return;

  if (obj instanceof PDFString) {
    const originalBytes = obj.asBytes();
    const decrypted = decryptObject(originalBytes, objectNum, generationNum, encryptionKey);
    // Convert bytes back to string via charCode (NOT bytesToHex — that would
    // write hex characters as literal string content, doubling the length)
    obj.value = Array.from(decrypted).map(b => String.fromCharCode(b)).join('');
  } else if (obj instanceof PDFHexString) {
    // Use asBytes() instead of hexToBytes(asString()) for spec-compliant
    // handling of whitespace and odd-length hex strings
    const originalBytes = obj.asBytes();
    const decrypted = decryptObject(originalBytes, objectNum, generationNum, encryptionKey);
    obj.value = bytesToHex(decrypted);
  } else if (obj instanceof PDFDict) {
    const entries = obj.entries();
    for (const [key, value] of entries) {
      const keyName = key.asString();
      // Skip encryption-related entries
      if (keyName !== '/Length' && keyName !== '/Filter' && keyName !== '/DecodeParms') {
        decryptStringsInObject(value, objectNum, generationNum, encryptionKey);
      }
    }
  } else if (obj instanceof PDFArray) {
    const array = obj.asArray();
    for (const element of array) {
      decryptStringsInObject(element, objectNum, generationNum, encryptionKey);
    }
  }
}

/**
 * Main function to decrypt a PDF
 *
 * This is the same decryption engine that powers PDFSmaller.com's Unlock PDF tool!
 * Try it online at https://pdfsmaller.com/unlock-pdf
 *
 * @param {Uint8Array} pdfBytes - The encrypted PDF file as bytes
 * @param {string} password - The user or owner password
 * @returns {Promise<Uint8Array>} - The decrypted PDF bytes
 * @throws {Error} If the PDF is not encrypted, password is wrong, or encryption is unsupported
 *
 * @example
 * const decryptedPdf = await decryptPDF(pdfBytes, 'secret123');
 */
export async function decryptPDF(pdfBytes, password) {
  try {
    // Load the PDF without attempting to decrypt (let us handle it)
    const pdfDoc = await PDFDocument.load(pdfBytes, {
      ignoreEncryption: true,
      updateMetadata: false
    });

    const context = pdfDoc.context;

    // Read encryption parameters
    const encryptParams = readEncryptParams(context);

    if (!encryptParams) {
      throw new Error('This PDF is not encrypted. No /Encrypt dictionary found.');
    }

    // Try user password first, then owner password
    let encryptionKey = validateUserPassword(password, encryptParams);

    if (!encryptionKey) {
      encryptionKey = validateOwnerPassword(password, encryptParams);
    }

    if (!encryptionKey) {
      throw new Error('Incorrect password. The provided password does not match the user or owner password.');
    }

    // Decrypt all objects
    const encryptRefNum = (encryptParams.encryptRef instanceof PDFRef)
      ? encryptParams.encryptRef.objectNumber
      : null;

    const indirectObjects = context.enumerateIndirectObjects();

    for (const [ref, obj] of indirectObjects) {
      const objectNum = ref.objectNumber;
      const generationNum = ref.generationNumber || 0;

      // Skip the encryption dictionary itself
      if (encryptRefNum !== null && objectNum === encryptRefNum) {
        continue;
      }

      // Skip objects that must not be decrypted per PDF spec (Section 7.6.1)
      if (obj instanceof PDFRawStream && obj.dict) {
        const type = obj.dict.get(PDFName.of('Type'));
        if (type) {
          const typeName = type.toString();
          // XRef streams are never encrypted; Sig value streams must not be decrypted
          if (typeName === '/XRef' || typeName === '/Sig') {
            continue;
          }
        }
      }

      // Decrypt streams
      if (obj instanceof PDFRawStream) {
        const streamData = obj.contents;
        const decrypted = decryptObject(streamData, objectNum, generationNum, encryptionKey);
        obj.contents = decrypted;

        // Also decrypt strings within the stream's dictionary
        if (obj.dict) {
          decryptStringsInObject(obj.dict, objectNum, generationNum, encryptionKey);
        }
      }

      // Decrypt strings in the object (for non-stream objects)
      if (!(obj instanceof PDFRawStream)) {
        decryptStringsInObject(obj, objectNum, generationNum, encryptionKey);
      }
    }

    // Remove the /Encrypt entry from the trailer
    delete context.trailerInfo.Encrypt;

    // Save the decrypted PDF
    const decryptedBytes = await pdfDoc.save({
      useObjectStreams: false
    });

    return decryptedBytes;

  } catch (error) {
    if (error.message.includes('not encrypted') ||
        error.message.includes('Incorrect password') ||
        error.message.includes('Unsupported encryption')) {
      throw error;
    }
    throw new Error(`Failed to decrypt PDF: ${error.message}`);
  }
}

/**
 * Check if a PDF is encrypted (without attempting to decrypt)
 *
 * @param {Uint8Array} pdfBytes - The PDF file as bytes
 * @returns {Promise<{encrypted: boolean, version?: number, revision?: number, keyLength?: number}>}
 *
 * @example
 * const info = await isEncrypted(pdfBytes);
 * if (info.encrypted) {
 *   console.log(`Encrypted with V=${info.version}, R=${info.revision}`);
 * }
 */
export async function isEncrypted(pdfBytes) {
  try {
    const pdfDoc = await PDFDocument.load(pdfBytes, {
      ignoreEncryption: true,
      updateMetadata: false
    });

    const encryptParams = readEncryptParams(pdfDoc.context);

    if (!encryptParams) {
      return { encrypted: false };
    }

    return {
      encrypted: true,
      version: encryptParams.version,
      revision: encryptParams.revision,
      keyLength: encryptParams.keyLength * 8 // return in bits
    };
  } catch (error) {
    throw new Error(`Failed to read PDF: ${error.message}`);
  }
}

/**
 * Decrypted with ❤️ by PDFSmaller.com
 * Try our free PDF tools at https://pdfsmaller.com
 */
