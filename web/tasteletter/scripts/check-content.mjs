#!/usr/bin/env node
// 배포 전 콘텐츠 검사. 하나라도 어긋나면 0이 아닌 코드로 끝나 deploy.sh가 배포하지 않습니다.
//
//   node web/tasteletter/scripts/check-content.mjs            # content/creators.js 검사
//   node web/tasteletter/scripts/check-content.mjs --example  # content/creators.example.js 검사
//   node web/tasteletter/scripts/check-content.mjs --deploy   # creators.js + config.js 공개 값까지(deploy.sh가 씀)
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// 첫 번째는 첫 화면의 대표 위시, 나머지 7개는 2열로 보여 줍니다.
const WISHES_PER_CREATOR = 8;
const MAX_IMAGE_BYTES = 100 * 1024;
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const CAMPAIGN = 'ct=tasteletter_2612';
// 스티비 '코드로 설치하기'의 form action 모양
const EMAIL_FORM_URL = /^https:\/\/stibee\.com\/api\/v1\.0\/lists\/[^/?#]+\/public\/subscribers$/;
const EMAIL_COPY_KEYS = [
  'label', 'privacyLabel', 'privacyDetail', 'adLabel', 'adDetail', 'detailToggle', 'submit',
  'done', 'already', 'errorEmpty', 'errorFormat', 'errorPrivacy', 'errorAd', 'errorSend',
];

const args = new Set(process.argv.slice(2));
const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), '../public');
const creatorsFile = args.has('--example') ? 'content/creators.example.js' : 'content/creators.js';

const errors = [];
const fail = (message) => errors.push(message);

// 페이지와 같은 방식(window.* 대입)으로 파일을 읽습니다.
function loadGlobal(file, name) {
  const path = resolve(publicDir, file);
  if (!existsSync(path)) {
    fail(`${file} 없음${file.endsWith('creators.js') ? ' (cp content/creators.example.js content/creators.js 로 시작)' : ''}`);
    return undefined;
  }
  const sandbox = { window: {} };
  try {
    vm.runInNewContext(readFileSync(path, 'utf8'), sandbox, { filename: file });
  } catch (error) {
    fail(`${file} 실행 오류: ${error.message}`);
    return undefined;
  }
  if (sandbox.window[name] === undefined) fail(`${file}: window.${name} 없음`);
  return sandbox.window[name];
}

const isFilledString = (v) => typeof v === 'string' && v.trim() !== '';
const isPositiveInt = (v) => Number.isInteger(v) && v > 0;

// ---------- 사진 정보(EXIF 등) ----------
function jpegMetadata(buf) {
  const found = [];
  let i = 2; // SOI 다음
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker === 0xda || marker === 0xd9) break; // 압축 데이터 시작, 끝
    const length = buf.readUInt16BE(i + 2);
    if (marker === 0xe1) {
      const head = buf.subarray(i + 4, i + 4 + 29).toString('latin1');
      if (head.startsWith('Exif')) found.push('EXIF');
      else if (head.startsWith('http://ns.adobe.com/xap')) found.push('XMP');
      else found.push('APP1');
    }
    if (marker === 0xed) found.push('IPTC');
    i += 2 + length;
  }
  return found;
}

function pngMetadata(buf) {
  const found = [];
  let i = 8;
  while (i + 8 <= buf.length) {
    const length = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    if (['eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(type)) found.push(type);
    if (type === 'IEND') break;
    i += 12 + length;
  }
  return found;
}

function webpMetadata(buf) {
  const found = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const type = buf.subarray(i, i + 4).toString('latin1');
    const length = buf.readUInt32LE(i + 4);
    if (type === 'EXIF' || type === 'XMP ') found.push(type.trim());
    i += 8 + length + (length % 2);
  }
  return found;
}

function imageMetadata(path) {
  const buf = readFileSync(path);
  if (buf[0] === 0xff && buf[1] === 0xd8) return jpegMetadata(buf);
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return pngMetadata(buf);
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') {
    return webpMetadata(buf);
  }
  return null; // 알 수 없는 형식
}

function checkImage(where, image) {
  if (!isFilledString(image)) return fail(`${where}: image 비어 있음`);
  const path = resolve(publicDir, image);
  if (!path.startsWith(publicDir + sep)) return fail(`${where}: image가 public 밖을 가리킴 (${image})`);
  if (!IMAGE_EXTENSIONS.has(extname(path).toLowerCase())) return fail(`${where}: jpg, png, webp만 (${image})`);
  if (!existsSync(path)) return fail(`${where}: 사진 파일 없음 (${image})`);
  const size = statSync(path).size;
  if (size > MAX_IMAGE_BYTES) fail(`${where}: ${Math.ceil(size / 1024)}KB, 100KB 이하만 (${image})`);
  const metadata = imageMetadata(path);
  if (metadata === null) fail(`${where}: 파일 내용이 jpg, png, webp가 아님 (${image})`);
  else if (metadata.length > 0) fail(`${where}: 사진 정보 있음 ${metadata.join(', ')} (${image})`);
}

// ---------- 크리에이터 ----------
const creators = loadGlobal(creatorsFile, 'TL_CREATORS');
if (creators !== undefined) {
  if (!Array.isArray(creators) || creators.length === 0) {
    fail(`${creatorsFile}: 크리에이터가 하나 이상 있어야 함`);
  } else {
    const seen = new Set();
    creators.forEach((creator, ci) => {
      const label = `크리에이터 ${creator?.id ?? `#${ci + 1}`}`;
      if (!isPositiveInt(creator?.id)) fail(`${label}: id는 1 이상의 정수`);
      else if (seen.has(creator.id)) fail(`${label}: id 중복`);
      else seen.add(creator.id);
      if (!isFilledString(creator?.title)) fail(`${label}: title 비어 있음`);
      if (!isFilledString(creator?.subtitle)) fail(`${label}: subtitle 비어 있음`);
      if (!isFilledString(creator?.moreTitle)) fail(`${label}: moreTitle 비어 있음`);
      const wishes = creator?.wishes;
      if (!Array.isArray(wishes) || wishes.length !== WISHES_PER_CREATOR) {
        fail(`${label}: 위시는 ${WISHES_PER_CREATOR}개 (지금 ${Array.isArray(wishes) ? wishes.length : 0}개)`);
      }
      (Array.isArray(wishes) ? wishes : []).forEach((wish, wi) => {
        const where = `${label} 위시 ${wi + 1}`;
        if (!isFilledString(wish?.reason)) fail(`${where}: reason 비어 있음`);
        if (!isFilledString(wish?.brand)) fail(`${where}: brand 비어 있음`);
        if (!isFilledString(wish?.name)) fail(`${where}: name 비어 있음`);
        checkImage(where, wish?.image);
      });
    });
  }
}

// ---------- 문구 ----------
const copy = loadGlobal('content/copy.js', 'TL_COPY');
if (copy !== undefined) {
  const reasons = copy?.after?.reasons;
  if (!Array.isArray(reasons) || reasons.length === 0) {
    fail('copy.js: after.reasons가 하나 이상 있어야 함');
  } else {
    const seen = new Set();
    reasons.forEach((r, i) => {
      if (!isPositiveInt(r?.id)) fail(`copy.js 이유 ${i + 1}: id는 1 이상의 정수`);
      else if (seen.has(r.id)) fail(`copy.js 이유 ${r.id}: id 중복`);
      else seen.add(r.id);
      if (!isFilledString(r?.label)) fail(`copy.js 이유 ${i + 1}: label 비어 있음`);
    });
  }
  for (const key of EMAIL_COPY_KEYS) {
    if (!isFilledString(copy?.after?.email?.[key])) fail(`copy.js: after.email.${key} 비어 있음`);
  }
}

// ---------- 공개 값(배포 때만) ----------
if (args.has('--deploy')) {
  const config = loadGlobal('config.js', 'TL_CONFIG');
  if (config !== undefined) {
    for (const key of ['posthogKey', 'posthogHost', 'appStoreUrl', 'privacyUrl', 'emailFormUrl']) {
      if (!isFilledString(config?.[key])) fail(`config.js: ${key} 비어 있음`);
    }
    for (const key of ['posthogHost', 'appStoreUrl', 'privacyUrl']) {
      if (isFilledString(config?.[key]) && !config[key].startsWith('https://')) fail(`config.js: ${key}는 https:// 주소`);
    }
    if (isFilledString(config?.appStoreUrl) && !config.appStoreUrl.includes(CAMPAIGN)) {
      fail(`config.js: appStoreUrl에 ${CAMPAIGN} 없음`);
    }
    if (isFilledString(config?.emailFormUrl) && !EMAIL_FORM_URL.test(config.emailFormUrl)) {
      fail('config.js: emailFormUrl은 스티비 코드로 설치하기의 form action 주소(https://stibee.com/api/v1.0/lists/.../public/subscribers)');
    }
  }
}

if (errors.length > 0) {
  console.error(`검사 실패 ${errors.length}건 (${relative(process.cwd(), publicDir) || '.'})`);
  for (const message of errors) console.error(`- ${message}`);
  process.exit(1);
}
console.log(`검사 통과: ${creatorsFile}${args.has('--deploy') ? ', config.js' : ''}`);
