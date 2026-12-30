/* SPDX-License-Identifier: Apache-2.0 */
"use strict";

const { detailXml, parseXml } = require("./xml");

// Complete, single elements only (TAK v1 detail.proto). Never split a
// WinTAK contact, repeated tag or other extension between XML and protobuf.
const fields = [
  ["takv", "takv", ["os", "version", "device", "platform"]],
  ["contact", "contact", ["endpoint", "callsign"]],
  ["__group", "group", ["role", "name"]],
  ["status", "status", ["battery"]],
  ["track", "track", ["course", "speed"]],
  ["precisionlocation", "precisionLocation", ["altsrc", "geopointsrc"]]
];

function numeric(value) {
  return (
    (typeof value === "number" ||
      (typeof value === "string" && value.trim() !== "")) &&
    Number.isFinite(Number(value))
  );
}

function validBattery(value) {
  const battery = Number(value);
  return (
    numeric(value) &&
    Number.isInteger(battery) &&
    battery >= 0 &&
    battery <= 4294967295
  );
}

function typedAttributes(name, keys, element) {
  const attrs = element && element._attributes;
  if (
    !attrs ||
    Object.keys(element).length !== 1 ||
    Object.keys(attrs).some((key) => !keys.includes(key)) ||
    keys.some((key) => key !== "endpoint" && attrs[key] === undefined)
  ) {
    return;
  }
  if (name === "track") {
    if (numeric(attrs.speed) && numeric(attrs.course)) {
      return { speed: Number(attrs.speed), course: Number(attrs.course) };
    }
    return;
  }
  if (name === "status") {
    if (validBattery(attrs.battery)) {
      return { battery: Number(attrs.battery) };
    }
    return;
  }
  return attrs;
}

function toDetail(detail) {
  const remaining = { ...detail };
  const result = {};
  fields.forEach(function ([tag, name, keys]) {
    const attrs = typedAttributes(name, keys, remaining[tag]);
    if (attrs) {
      result[name] = attrs;
      delete remaining[tag];
    }
  });
  if (Object.keys(remaining).length) {
    result.xmlDetail = detailXml(remaining);
  }
  return result;
}

function fromDetail(detail) {
  if (detail.xmlDetail !== undefined && typeof detail.xmlDetail !== "string") {
    throw new Error("Invalid TAK xmlDetail");
  }
  let opaque = {};
  if (detail.xmlDetail) {
    opaque = parseXml("<detail>" + detail.xmlDetail + "</detail>").detail;
  }
  const typed = {};
  fields.forEach(function ([tag, name, keys]) {
    // Preserve the original XML in preference to a duplicate typed field.
    const data = detail[name];
    if (
      data !== undefined &&
      (!data || typeof data !== "object" || Array.isArray(data))
    ) {
      throw new Error("Invalid TAK " + name);
    }
    if (data && !opaque[tag]) {
      const attrs = {};
      keys.forEach(function (key) {
        if (data[key] !== undefined) {
          if (
            (name === "track" && !numeric(data[key])) ||
            (name === "status" && !validBattery(data[key]))
          ) {
            throw new Error("Invalid TAK " + key);
          }
          attrs[key] = data[key];
        } else if (name === "track" || name === "status") {
          attrs[key] = 0; // Default-valued proto3 scalars may be absent.
        }
      });
      typed[tag] = { _attributes: attrs };
    }
  });
  // Keep the conventional TAK order around the opaque XML fragment.
  const { takv, contact, ...rest } = typed;
  const leading = {};
  if (takv) {
    leading.takv = takv;
  }
  if (contact) {
    leading.contact = contact;
  }
  return { ...leading, ...opaque, ...rest };
}

module.exports = { numeric, toDetail, fromDetail };
