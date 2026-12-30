#!/usr/bin/env node
/* TAK Node-RED Nodes.

Copyright Sensors & Signals LLC https://www.snstac.com/

Licensed under the Apache License, Version 2.0 (the 'License');
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an 'AS IS' BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

"use strict";

const { TextDecoder } = require("util");
const protobuf = require("protobufjs");
const varint = require("varint");
const { checkSize, checkObject, parseXml, eventXml } = require("./xml");
const { numeric, toDetail, fromDetail } = require("./detail");

// Read the pinned local schema without loading the wrapper's global TakMessage.
const schema = require.resolve("@vidterra/tak.js/assets/takmessage.proto");
const TakMessage = protobuf
  .loadSync(schema)
  .lookupType("atakmap.commoncommo.protobuf.v1.TakMessage");
const MAGIC = 0xbf;
const MESH = Buffer.from([MAGIC, 1, MAGIC]);
const utf8 = new TextDecoder("utf-8", { fatal: true });

function cotType2SIDC(type) {
  const parts = type.split("-");
  if (!parts[1] || !parts[2]) {
    return;
  }
  let affiliation = parts[1];
  if (affiliation.includes(".")) {
    affiliation = "n";
  }
  return (
    "s" +
    affiliation +
    parts[2] +
    "p" +
    (parts[3] || "-") +
    (parts[4] || "-") +
    (parts[5] || "-") +
    "--------"
  );
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function validate(event) {
  const attrs = event && event._attributes;
  const point = event && event.point && event.point._attributes;
  if (
    !record(attrs) ||
    !record(point) ||
    (event.detail !== undefined && !record(event.detail))
  ) {
    throw new Error("Expected a CoT event with a point and attributes");
  }
  ["uid", "type", "how"].forEach(function (key) {
    if (typeof attrs[key] !== "string" || !attrs[key].trim()) {
      throw new Error("Invalid CoT " + key);
    }
  });
  ["time", "start", "stale"].forEach(function (key) {
    const instant = Date.parse(attrs[key]);
    if (
      typeof attrs[key] !== "string" ||
      !Number.isFinite(instant) ||
      instant < 0
    ) {
      throw new Error("Invalid CoT " + key);
    }
  });
  ["lat", "lon", "hae", "ce", "le"].forEach(function (key) {
    if (
      (key === "lat" || key === "lon" || point[key] !== undefined) &&
      !numeric(point[key])
    ) {
      throw new Error("Invalid CoT " + key);
    }
  });
  if (Math.abs(point.lat) > 90 || Math.abs(point.lon) > 180) {
    throw new Error("CoT coordinates out of range");
  }
}

function toProto(event) {
  const attrs = event._attributes;
  const point = event.point._attributes;
  const cotEvent = {
    type: attrs.type,
    uid: attrs.uid,
    how: attrs.how,
    access: attrs.access,
    qos: attrs.qos,
    opex: attrs.opex,
    sendTime: Date.parse(attrs.time),
    startTime: Date.parse(attrs.start),
    staleTime: Date.parse(attrs.stale),
    lat: Number(point.lat),
    lon: Number(point.lon),
    hae: Number(point.hae === undefined ? 999999 : point.hae),
    ce: Number(point.ce === undefined ? 999999 : point.ce),
    le: Number(point.le === undefined ? 999999 : point.le)
  };
  if (event.detail) {
    cotEvent.detail = toDetail(event.detail);
  }
  return { takControl: {}, cotEvent };
}

function timestamp(value) {
  if (
    !numeric(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < 0
  ) {
    throw new Error("Invalid TAK timestamp");
  }
  return new Date(Number(value)).toISOString();
}

function fromProto(data) {
  const event = {
    _attributes: {
      version: "2.0",
      uid: data.uid,
      type: data.type,
      time: timestamp(data.sendTime),
      start: timestamp(data.startTime),
      stale: timestamp(data.staleTime),
      how: data.how,
      access: data.access,
      qos: data.qos,
      opex: data.opex
    },
    point: {
      _attributes: {
        lat: data.lat,
        lon: data.lon,
        hae: data.hae,
        ce: data.ce,
        le: data.le
      }
    }
  };
  if (data.detail) {
    if (!record(data.detail)) {
      throw new Error("Invalid TAK detail");
    }
    event.detail = fromDetail(data.detail);
  }
  return { event };
}

function unframe(buffer) {
  if (buffer.subarray(0, MESH.length).equals(MESH)) {
    return buffer.subarray(MESH.length);
  }
  const length = varint.decode(buffer, 1);
  const start = 1 + varint.decode.bytes;
  if (
    !length ||
    length !== buffer.length - start ||
    varint.encodingLength(length) !== varint.decode.bytes
  ) {
    throw new Error("Invalid TAK v1 stream length or unsupported mesh version");
  }
  return buffer.subarray(start);
}

function decodeFrame(buffer) {
  const body = unframe(buffer);
  const message = TakMessage.decode(body);
  const proto = TakMessage.toObject(message, { longs: String });
  if (!proto.cotEvent && !proto.takControl) {
    throw new Error("Missing TAK event or control");
  }
  if (proto.cotEvent) {
    // Proto3 omits zero coordinates, error bounds and epoch timestamps.
    const event = proto.cotEvent;
    ["lat", "lon", "hae", "ce", "le"].forEach(function (key) {
      event[key] = message.cotEvent[key];
    });
    ["sendTime", "startTime", "staleTime"].forEach(function (key) {
      event[key] = message.cotEvent[key].toString();
    });
    if (event.detail && event.detail.track) {
      const track = message.cotEvent.detail.track;
      event.detail.track = { speed: track.speed, course: track.course };
    }
    if (event.detail && event.detail.status) {
      event.detail.status.battery = message.cotEvent.detail.status.battery;
    }
  }
  // Reframe original bytes without dropping unknown protobuf fields.
  return { proto, body };
}

function convert(value) {
  let cot;
  let proto;
  let body;
  const objectInput = record(value) && !Buffer.isBuffer(value);
  if (objectInput) {
    checkObject(value);
    if (value.cotEvent) {
      proto = value;
    } else {
      cot = value;
    }
  } else if (Buffer.isBuffer(value) || typeof value === "string") {
    checkSize(value);
    if (Buffer.isBuffer(value) && value[0] === MAGIC) {
      const frame = decodeFrame(value);
      proto = frame.proto;
      body = frame.body;
    } else {
      cot = parseXml(Buffer.isBuffer(value) ? utf8.decode(value) : value);
    }
  } else {
    throw new Error("Expected CoT XML, a TAK buffer or an event object");
  }
  if (proto && proto.cotEvent) {
    cot = fromProto(proto.cotEvent);
  }
  if (cot) {
    validate(cot.event);
  }
  return { cot, proto, body, objectInput };
}

function outputs(value) {
  const { cot, proto, body, objectInput } = convert(value);
  let first = proto || cot;
  if (objectInput) {
    first = eventXml(cot);
  }
  const bytes =
    body ||
    TakMessage.encode(
      TakMessage.fromObject(proto || toProto(cot.event))
    ).finish();
  const header = Buffer.from([MAGIC, ...varint.encode(bytes.length)]);
  const mesh = Buffer.concat([MESH, bytes]);
  const stream = Buffer.concat([header, bytes]);
  checkSize(mesh);
  checkSize(stream);
  return [{ payload: first }, { payload: mesh }, { payload: stream }];
}

function handlePayload(value) {
  try {
    return { payload: outputs(value) };
  } catch (error) {
    const reason = (error && error.message) || "conversion failed";
    return {
      error: new Error("Invalid TAK payload: " + String(reason).slice(0, 180))
    };
  }
}

function decodeCOT(value) {
  const hex = /^bf(?:[a-f0-9]{2})+$/i;
  if (typeof value === "string" && hex.test(value)) {
    checkSize(value);
    value = Buffer.from(value, "hex");
  }
  const { cot, proto } = convert(value);
  return proto || cot;
}

function worldmapEvent(value) {
  const { cot } = convert(value);
  if (!cot) {
    throw new Error("TAK control message has no Worldmap point");
  }
  return cot.event;
}

module.exports = {
  handlePayload,
  cotType2SIDC,
  encodeCOT: outputs,
  decodeCOT,
  worldmapEvent
};
