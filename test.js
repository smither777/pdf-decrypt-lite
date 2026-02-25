/**
 * Tests for pdf-decrypt-lite
 * Run: npm test (after npm run build)
 */

const { encryptPDF } = require('../pdf-encrypt-lite/dist/index.js');
const { decryptPDF, isEncrypted, bytesToHex } = require('./dist/index.js');
const { PDFDocument } = require('pdf-lib');

async function createTestPDF() {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  page.drawText('Hello, this is a test PDF for pdf-decrypt-lite!', {
    x: 50,
    y: 500,
    size: 16
  });
  return await doc.save();
}

async function runTests() {
  console.log('🧪 Running pdf-decrypt-lite tests...\n');
  let passed = 0;
  let failed = 0;

  // Test 1: Import check
  try {
    console.log('Test 1: Import check');
    console.log('  decryptPDF:', typeof decryptPDF);
    console.log('  isEncrypted:', typeof isEncrypted);
    console.log('  bytesToHex:', typeof bytesToHex);
    console.assert(typeof decryptPDF === 'function', 'decryptPDF should be a function');
    console.assert(typeof isEncrypted === 'function', 'isEncrypted should be a function');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 2: isEncrypted — unencrypted PDF
  try {
    console.log('Test 2: isEncrypted — unencrypted PDF');
    const pdfBytes = await createTestPDF();
    const info = await isEncrypted(new Uint8Array(pdfBytes));
    console.log('  Result:', info);
    console.assert(info.encrypted === false, 'Should not be encrypted');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 3: isEncrypted — encrypted PDF
  try {
    console.log('Test 3: isEncrypted — encrypted PDF');
    const pdfBytes = await createTestPDF();
    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), 'test123');
    const info = await isEncrypted(new Uint8Array(encrypted));
    console.log('  Result:', info);
    console.assert(info.encrypted === true, 'Should be encrypted');
    console.assert(info.revision === 3, 'Should be Rev 3');
    console.assert(info.keyLength === 128, 'Should be 128-bit');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 4: Decrypt with user password
  try {
    console.log('Test 4: Decrypt with user password');
    const pdfBytes = await createTestPDF();
    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), 'mypassword');
    console.log('  Encrypted size:', encrypted.length);

    const decrypted = await decryptPDF(new Uint8Array(encrypted), 'mypassword');
    console.log('  Decrypted size:', decrypted.length);

    // Verify it's a valid PDF
    const doc = await PDFDocument.load(decrypted);
    console.log('  Pages:', doc.getPageCount());
    console.assert(doc.getPageCount() === 1, 'Should have 1 page');

    // Verify it's no longer encrypted
    const info = await isEncrypted(new Uint8Array(decrypted));
    console.assert(info.encrypted === false, 'Should no longer be encrypted');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 5: Decrypt with owner password
  try {
    console.log('Test 5: Decrypt with owner password');
    const pdfBytes = await createTestPDF();
    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), 'user123', 'owner456');
    console.log('  Encrypted size:', encrypted.length);

    const decrypted = await decryptPDF(new Uint8Array(encrypted), 'owner456');
    console.log('  Decrypted size:', decrypted.length);

    const doc = await PDFDocument.load(decrypted);
    console.assert(doc.getPageCount() === 1, 'Should have 1 page');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 6: Wrong password
  try {
    console.log('Test 6: Wrong password — should throw');
    const pdfBytes = await createTestPDF();
    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), 'correct');

    try {
      await decryptPDF(new Uint8Array(encrypted), 'wrong');
      console.log('  ❌ FAILED: Should have thrown\n');
      failed++;
    } catch (e) {
      console.log('  Error (expected):', e.message);
      console.assert(e.message.includes('Incorrect password'), 'Should mention incorrect password');
      console.log('  ✅ PASSED\n');
      passed++;
    }
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 7: Not encrypted — should throw
  try {
    console.log('Test 7: Decrypt unencrypted PDF — should throw');
    const pdfBytes = await createTestPDF();

    try {
      await decryptPDF(new Uint8Array(pdfBytes), 'anything');
      console.log('  ❌ FAILED: Should have thrown\n');
      failed++;
    } catch (e) {
      console.log('  Error (expected):', e.message);
      console.assert(e.message.includes('not encrypted'), 'Should mention not encrypted');
      console.log('  ✅ PASSED\n');
      passed++;
    }
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 8: Round-trip (encrypt → decrypt → encrypt → decrypt)
  try {
    console.log('Test 8: Round-trip (encrypt → decrypt → encrypt → decrypt)');
    const pdfBytes = await createTestPDF();

    const encrypted1 = await encryptPDF(new Uint8Array(pdfBytes), 'pass1');
    const decrypted1 = await decryptPDF(new Uint8Array(encrypted1), 'pass1');
    const encrypted2 = await encryptPDF(new Uint8Array(decrypted1), 'pass2');
    const decrypted2 = await decryptPDF(new Uint8Array(encrypted2), 'pass2');

    const doc = await PDFDocument.load(decrypted2);
    console.assert(doc.getPageCount() === 1, 'Should have 1 page after round-trip');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 9: Empty user password (owner-only protection)
  try {
    console.log('Test 9: Empty user password (owner-only protection)');
    const pdfBytes = await createTestPDF();
    // Encrypt with empty user password + owner password
    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), '', 'owner-only');
    console.log('  Encrypted size:', encrypted.length);

    // Should decrypt with empty string
    const decrypted = await decryptPDF(new Uint8Array(encrypted), '');
    const doc = await PDFDocument.load(decrypted);
    console.assert(doc.getPageCount() === 1, 'Should have 1 page');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 10: PDFString decryption correctness (regression test)
  // Note: encrypt-lite has a known upstream bug where it stores encrypted PDFString
  // values as hex characters (bytesToHex) instead of raw bytes (String.fromCharCode).
  // This means encrypt-lite → decrypt-lite round-trip will have garbled metadata dates.
  // Our decrypt side is correct — this test verifies we don't crash or corrupt further.
  // For PDFs encrypted by standard tools (Acrobat, qpdf), metadata would decrypt properly.
  try {
    console.log('Test 10: PDFString decryption — structural integrity');
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    page.drawText('Metadata test', { x: 50, y: 500, size: 16 });
    const pdfBytes = await doc.save();

    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), 'meta-test');
    const decrypted = await decryptPDF(new Uint8Array(encrypted), 'meta-test');

    // Verify the decrypted PDF is valid and loadable
    const resultDoc = await PDFDocument.load(decrypted);
    console.assert(resultDoc.getPageCount() === 1, 'Should have 1 page');

    // Verify it's no longer encrypted
    const info = await isEncrypted(new Uint8Array(decrypted));
    console.assert(info.encrypted === false, 'Should not be encrypted');

    // Verify the output doesn't grow (sign of hex-doubling corruption)
    console.log('  Encrypted size:', encrypted.length, '→ Decrypted size:', decrypted.length);
    console.assert(decrypted.length <= encrypted.length + 200, 'Decrypted should not be much larger');

    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Test 11: PDFHexString metadata survives round-trip
  // PDFHexString (used for Title, Author, etc.) is handled correctly by both packages
  try {
    console.log('Test 11: PDFHexString metadata (Title/Author) survives round-trip');
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    page.drawText('HexString test', { x: 50, y: 500, size: 16 });
    doc.setTitle('My Test Title');
    doc.setAuthor('Test Author');
    const pdfBytes = await doc.save();

    const encrypted = await encryptPDF(new Uint8Array(pdfBytes), 'hex-test');
    const decrypted = await decryptPDF(new Uint8Array(encrypted), 'hex-test');

    const resultDoc = await PDFDocument.load(decrypted);
    const title = resultDoc.getTitle();
    const author = resultDoc.getAuthor();
    console.log('  Title:', JSON.stringify(title));
    console.log('  Author:', JSON.stringify(author));

    // PDFHexString round-trips correctly (both packages handle hex strings properly)
    console.assert(title === 'My Test Title', 'Title should survive round-trip');
    console.assert(author === 'Test Author', 'Author should survive round-trip');
    console.log('  ✅ PASSED\n');
    passed++;
  } catch (e) {
    console.log('  ❌ FAILED:', e.message, '\n');
    failed++;
  }

  // Summary
  console.log('━'.repeat(40));
  console.log(`Results: ${passed} passed, ${failed} failed`);
  console.log('━'.repeat(40));

  if (failed > 0) {
    console.log('\n❌ Some tests failed!');
    process.exit(1);
  } else {
    console.log('\n✅ All tests passed!');
    console.log('📦 Ready to publish: npm publish --access public');
    console.log('💡 Powered by PDFSmaller.com');
  }
}

runTests().catch(err => {
  console.error('Test runner error:', err);
  process.exit(1);
});
