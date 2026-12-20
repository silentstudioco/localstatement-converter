/**
 * Isomorphic (Browser + Web Worker + Node 24) security-hardened XML parser.
 * Uses Uint8Array + TextEncoder/TextDecoder without Node Buffer dependencies.
 *
 * Security guarantees:
 * - Blocks DOCTYPE / ENTITY / ELEMENT / ATTLIST declarations (XXE & Billion Laughs).
 * - Enforces maxBytes, maxDepth, and maxNodes limits.
 * - Keeps all text values as raw strings (never coerces amounts or leading-zero IDs into Numbers).
 */

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

export const DEFAULT_XML_LIMITS = Object.freeze({
  maxBytes: 15 * 1024 * 1024,
  maxDepth: 48,
  maxNodes: 200_000
});

const FORBIDDEN_DTD_RE = /<!\s*(DOCTYPE|ENTITY|ELEMENT|ATTLIST)\b/i;

const NAMED_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
});

export function decodeXmlEntities(text) {
  if (!text || !text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity) => {
    if (entity[0] === '#') {
      const codePoint = entity[1].toLowerCase() === 'x'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) {
        throw new Error(`Invalid numeric XML entity: ${full}`);
      }
      return String.fromCodePoint(codePoint);
    }
    if (Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)) {
      return NAMED_ENTITIES[entity];
    }
    throw new Error(`Disallowed custom XML entity reference: &${entity};`);
  });
}

export function localNameOf(qName) {
  const idx = qName.indexOf(':');
  return idx === -1 ? qName : qName.slice(idx + 1);
}

function parseAttributes(attrText) {
  const attrs = Object.create(null);
  if (!attrText || !attrText.trim()) return attrs;
  const re = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(attrText)) !== null) {
    const name = match[1];
    const rawVal = match[3] !== undefined ? match[3] : match[4];
    const decoded = decodeXmlEntities(rawVal);
    attrs[name] = decoded;
    const local = localNameOf(name);
    if (!(local in attrs)) attrs[local] = decoded;
  }
  return attrs;
}

export function parseSafeXml(xmlInput, customLimits = {}) {
  const limits = { ...DEFAULT_XML_LIMITS, ...customLimits };
  let xml = '';
  let byteLen = 0;

  if (xmlInput instanceof Uint8Array) {
    byteLen = xmlInput.byteLength;
    if (byteLen === 0) throw new Error('XML input is empty');
    if (byteLen > limits.maxBytes) {
      throw new Error(`XML exceeds maximum allowed size (${byteLen} > ${limits.maxBytes} bytes)`);
    }
    xml = utf8Decoder.decode(xmlInput);
  } else if (xmlInput instanceof ArrayBuffer) {
    byteLen = xmlInput.byteLength;
    if (byteLen === 0) throw new Error('XML input is empty');
    if (byteLen > limits.maxBytes) {
      throw new Error(`XML exceeds maximum allowed size (${byteLen} > ${limits.maxBytes} bytes)`);
    }
    xml = utf8Decoder.decode(new Uint8Array(xmlInput));
  } else {
    xml = String(xmlInput ?? '');
    byteLen = utf8Encoder.encode(xml).byteLength;
    if (byteLen === 0) throw new Error('XML input is empty');
    if (byteLen > limits.maxBytes) {
      throw new Error(`XML exceeds maximum allowed size (${byteLen} > ${limits.maxBytes} bytes)`);
    }
  }

  const cleaned = xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml;
  if (!cleaned.trim()) {
    throw new Error('XML input is empty');
  }
  if (FORBIDDEN_DTD_RE.test(cleaned)) {
    throw new Error('Security violation: XML DOCTYPE and ENTITY declarations are forbidden (XXE protection)');
  }

  const rootHolder = {
    name: '#document',
    localName: '#document',
    attrs: Object.create(null),
    children: [],
    textParts: []
  };
  const stack = [rootHolder];
  let nodeCount = 0;
  let pos = 0;
  const len = cleaned.length;

  while (pos < len) {
    const lt = cleaned.indexOf('<', pos);
    if (lt === -1) {
      const tail = cleaned.slice(pos);
      if (tail.trim() && stack.length > 1) {
        stack[stack.length - 1].textParts.push(decodeXmlEntities(tail));
      }
      break;
    }
    if (lt > pos && stack.length > 1) {
      const chunk = cleaned.slice(pos, lt);
      if (chunk) stack[stack.length - 1].textParts.push(decodeXmlEntities(chunk));
    }

    if (cleaned.startsWith('<!--', lt)) {
      const endComment = cleaned.indexOf('-->', lt + 4);
      if (endComment === -1) throw new Error('Unclosed XML comment');
      pos = endComment + 3;
      continue;
    }
    if (cleaned.startsWith('<![CDATA[', lt)) {
      const endCdata = cleaned.indexOf(']]>', lt + 9);
      if (endCdata === -1) throw new Error('Unclosed CDATA section');
      if (stack.length > 1) {
        stack[stack.length - 1].textParts.push(cleaned.slice(lt + 9, endCdata));
      }
      pos = endCdata + 3;
      continue;
    }
    if (cleaned.startsWith('<?', lt)) {
      const endPi = cleaned.indexOf('?>', lt + 2);
      if (endPi === -1) throw new Error('Unclosed XML processing instruction');
      pos = endPi + 2;
      continue;
    }
    if (cleaned.startsWith('<!', lt)) {
      throw new Error('Security violation: XML markup declarations (<!...>) are forbidden');
    }

    let gt = lt + 1;
    let quote = '';
    while (gt < len) {
      const ch = cleaned[gt];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) throw new Error('Unclosed XML tag');

    const rawTag = cleaned.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!rawTag) throw new Error('Empty XML tag');

    if (rawTag[0] === '/') {
      const closeName = rawTag.slice(1).trim();
      if (stack.length <= 1) {
        throw new Error(`Unexpected closing tag </${closeName}>`);
      }
      const top = stack.pop();
      if (top.name !== closeName) {
        throw new Error(`Mismatched XML tag: expected </${top.name}>, found </${closeName}>`);
      }
      top.text = top.textParts.join('').trim();
      delete top.textParts;
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const tagBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = tagBody.search(/\s/);
    const tagName = spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx);
    const attrPart = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx + 1);

    if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(tagName)) {
      throw new Error(`Invalid XML element name: "${tagName.slice(0, 30)}"`);
    }

    nodeCount++;
    if (nodeCount > limits.maxNodes) {
      throw new Error(`XML exceeds maximum allowed element count (${limits.maxNodes})`);
    }
    const nextDepth = selfClosing ? stack.length : stack.length + 1;
    if (nextDepth - 1 > limits.maxDepth) {
      throw new Error(`XML exceeds maximum allowed nesting depth (${limits.maxDepth})`);
    }

    const node = {
      name: tagName,
      localName: localNameOf(tagName),
      attrs: parseAttributes(attrPart),
      children: [],
      text: '',
      textParts: []
    };
    stack[stack.length - 1].children.push(node);

    if (!selfClosing) {
      stack.push(node);
    } else {
      delete node.textParts;
    }
  }

  if (stack.length !== 1) {
    throw new Error(`Unclosed XML element <${stack[stack.length - 1].name}>`);
  }
  if (rootHolder.children.length !== 1) {
    throw new Error(`XML must have exactly one root element (found ${rootHolder.children.length})`);
  }
  return rootHolder.children[0];
}

export function findChild(node, localName) {
  if (!node || !node.children) return null;
  return node.children.find((c) => c.localName === localName) || null;
}

export function findChildren(node, localName) {
  if (!node || !node.children) return [];
  return node.children.filter((c) => c.localName === localName);
}

export function findPathNode(node, pathSegments) {
  let cur = node;
  for (const seg of pathSegments) {
    cur = findChild(cur, seg);
    if (!cur) return null;
  }
  return cur;
}

export function findPathText(node, pathSegments, fallback = '') {
  const target = findPathNode(node, pathSegments);
  return target ? target.text : fallback;
}

export function findPathAttr(node, pathSegments, attrName, fallback = '') {
  const target = findPathNode(node, pathSegments);
  if (!target || !target.attrs) return fallback;
  return target.attrs[attrName] ?? fallback;
}
