/* SPDX-License-Identifier: Apache-2.0 */
"use strict";

const { SaxesParser } = require("saxes");
const builder = require("xmlbuilder");

const MAX_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_ELEMENTS = 32768;

function checkSize(value) {
  if (Buffer.byteLength(value) > MAX_BYTES) {
    throw new Error("TAK payload exceeds 1 MiB");
  }
}

// Bound work before serializing objects, including cycles and shared subtrees.
function checkObject(input) {
  let bytes = 0;
  let count = 0;
  function visit(value, depth) {
    count += 1;
    if (depth > MAX_DEPTH || count > MAX_ELEMENTS * 4) {
      throw new Error("TAK object is too deep or complex");
    }
    if (value && typeof value === "object") {
      if (ArrayBuffer.isView(value)) {
        throw new Error("Unexpected nested binary data in TAK object");
      }
      if (Array.isArray(value) && value.length > MAX_ELEMENTS) {
        throw new Error("Too many TAK elements");
      }
      Object.keys(value).forEach(function (key) {
        const item = value[key];
        let repetitions = 1;
        if (Array.isArray(item)) {
          repetitions = Math.max(item.length, 1);
        }
        bytes += Buffer.byteLength(key) * repetitions;
        visit(item, depth + 1);
      });
    } else {
      bytes += Buffer.byteLength(String(value));
    }
    if (bytes > MAX_BYTES) {
      throw new Error("TAK object exceeds 1 MiB");
    }
  }
  visit(input, 0);
}

// Retain the compact _attributes / _text shape used by existing flows.
function append(parent, key, value) {
  if (!Object.prototype.hasOwnProperty.call(parent, key)) {
    Object.defineProperty(parent, key, {
      value,
      enumerable: true,
      writable: true
    });
  } else if (Array.isArray(parent[key])) {
    parent[key].push(value);
  } else {
    parent[key] = [parent[key], value];
  }
}

function parseXml(xml) {
  checkSize(xml);
  const parser = new SaxesParser();
  const doc = {};
  const stack = [doc];
  let count = 0;
  function current() {
    return stack[stack.length - 1];
  }
  parser.on("doctype", function () {
    throw new Error("DOCTYPE is not supported");
  });
  parser.on("xmldecl", function (decl) {
    const attrs = { version: decl.version };
    if (decl.encoding) {
      attrs.encoding = decl.encoding;
    }
    if (decl.standalone) {
      attrs.standalone = decl.standalone;
    }
    doc._declaration = { _attributes: attrs };
  });
  parser.on("opentag", function (tag) {
    count += 1;
    if (stack.length > MAX_DEPTH || count > MAX_ELEMENTS) {
      throw new Error("CoT XML is too deep or complex");
    }
    const child = {};
    if (Object.keys(tag.attributes).length) {
      child._attributes = { ...tag.attributes };
    }
    append(current(), tag.name, child);
    stack.push(child);
  });
  parser.on("closetag", function () {
    stack.pop();
  });
  parser.on("text", function (text) {
    if (text.trim()) {
      append(current(), "_text", text);
    }
  });
  parser.on("cdata", function (text) {
    append(current(), "_cdata", text);
  });
  parser.on("comment", function (text) {
    append(current(), "_comment", text);
  });
  parser.on("error", function () {
    throw new Error("Invalid or unsupported CoT XML at line " + parser.line);
  });
  parser.write(xml).close();
  return doc;
}

function writeChildren(parent, children) {
  Object.entries(children).forEach(function ([key, value]) {
    if (key === "_attributes") {
      parent.att(value);
      return;
    }
    const items = [].concat(value);
    items.forEach(function (item) {
      if (key === "_text") {
        parent.txt(item);
      } else if (key === "_cdata") {
        parent.cdata(item);
      } else if (key === "_comment") {
        parent.comment(item);
      } else if (item && typeof item === "object") {
        writeChildren(parent.ele(key), item);
      } else {
        parent.ele(key).txt(item);
      }
    });
  });
}

function eventXml(cot) {
  const attrs = (cot._declaration && cot._declaration._attributes) || {
    version: "1.0",
    encoding: "UTF-8",
    standalone: "yes"
  };
  let standalone;
  if (attrs.standalone !== undefined) {
    standalone = attrs.standalone === "yes";
  }
  const root = builder.create(
    "event",
    {
      version: attrs.version,
      encoding: attrs.encoding,
      standalone
    },
    {},
    { ignoreDecorators: true }
  );
  writeChildren(root, cot.event);
  const xml = root.end({ pretty: true, newline: "\r\n" });
  checkSize(xml);
  return xml;
}

function detailXml(children) {
  const root = builder.create(
    "detail",
    {},
    {},
    { headless: true, ignoreDecorators: true }
  );
  writeChildren(root, children);
  return root.children.map((child) => child.toString()).join("");
}

module.exports = {
  MAX_BYTES,
  checkSize,
  checkObject,
  parseXml,
  eventXml,
  detailXml
};
