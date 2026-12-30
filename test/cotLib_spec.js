const assert = require("node:assert/strict");
const { encodeCOT, decodeCOT, handlePayload } = require("../tak/cotLib");
const { MAX_BYTES } = require("../tak/xml");
const {
  testXML,
  testJSON,
  testProtoJSON,
  mesh,
  stream,
  body,
} = require("./fixtures");

function convert(payload) {
  const result = handlePayload(payload);
  assert.ifError(result.error);
  assert.equal(result.payload.length, 3);
  return result.payload.map((output) => output.payload);
}

function eventWith(detail) {
  return testXML.replace(
    /<detail>.*<\/detail>/,
    detail ? "<detail>" + detail + "</detail>" : ""
  );
}

describe("CoT and TAK v1 wire fidelity", () => {
  it("encodes valid protobuf JSON without mutating the input", () => {
    const payload = structuredClone(testProtoJSON);
    payload.error = "keep";
    const output = encodeCOT(payload);
    assert.equal(payload.error, "keep");
    assert.deepEqual(payload.cotEvent, testProtoJSON.cotEvent);
    assert.deepEqual(decodeCOT(output[0].payload), testJSON);
    assert.equal(decodeCOT(output[1].payload).cotEvent.uid, "TEST-UID");
    assert.equal(
      decodeCOT(output[2].payload).cotEvent.detail.track.course,
      207.2594673459405
    );
  });

  it("rejects an empty object instead of sending empty buffers", () => {
    assert.throws(() => encodeCOT({}), /event/);
  });

  it("does not invent details when no detail was provided", () => {
    const proto = structuredClone(testProtoJSON);
    delete proto.cotEvent.detail;
    const [xml, meshOut, streamOut] = convert(proto);
    assert.equal(decodeCOT(xml).event.detail, undefined);
    assert.equal(decodeCOT(meshOut).cotEvent.detail, undefined);
    assert.equal(decodeCOT(streamOut).cotEvent.detail, undefined);
    assert.equal(convert(eventWith(""))[0].event.detail, undefined);
  });

  it("emits the complete independently specified mesh and stream vectors", () => {
    const proto = {
      cotEvent: {
        type: "a-f-G",
        uid: "A",
        sendTime: 1,
        startTime: 1,
        staleTime: 2,
        how: "m-g",
        lat: 1,
        lon: -2,
        hae: 0,
        ce: 0,
        le: 0,
      },
    };
    const [, meshOut, streamOut] = convert(proto);
    assert.deepEqual(meshOut, mesh);
    assert.deepEqual(streamOut, stream);
    assert.equal(decodeCOT(mesh.toString("hex")).cotEvent.sendTime, "1");
    assert.equal(decodeCOT(stream).cotEvent.lon, -2);
  });

  it("encodes the full multi-byte stream length and preserves the body", () => {
    const [, meshOut, streamOut] = convert(testXML);
    const length = meshOut.length - 3;
    assert.ok(length > 127 && length < 16384);
    assert.deepEqual(
      [...streamOut.subarray(0, 3)],
      [191, 128 + (length % 128), Math.floor(length / 128)]
    );
    assert.deepEqual(streamOut.subarray(3), meshOut.subarray(3));
    assert.deepEqual(convert(streamOut)[1], meshOut);
    assert.deepEqual(convert(meshOut)[2], streamOut);
  });

  it("keeps unknown protobuf fields when changing framing", () => {
    const extended = Buffer.concat([mesh, Buffer.from("1801", "hex")]);
    assert.deepEqual(convert(extended)[2].subarray(2), extended.subarray(3));
  });

  it("forwards control-only frames without fabricating an event", () => {
    const control = Buffer.from("bf01bf0a020801", "hex");
    const [json, meshOut, streamOut] = convert(control);
    assert.deepEqual(json, { takControl: { minProtoVersion: 1 } });
    assert.deepEqual(meshOut, control);
    assert.equal(streamOut.toString("hex"), "bf040a020801");
  });

  it("retains timestamps, zero coordinates, optional event fields and bounds", () => {
    const cot = structuredClone(testJSON);
    Object.assign(cot.event._attributes, {
      access: "Private",
      qos: "r",
      opex: "demo",
    });
    cot.event.point._attributes = { lat: 0, lon: 0, ce: 0 };
    const [xml, meshOut] = convert(cot);
    assert.equal(decodeCOT(xml).event.point._attributes.lat, "0");
    const { cotEvent } = decodeCOT(meshOut);
    assert.equal(cotEvent.lat, 0);
    assert.equal(cotEvent.lon, 0);
    assert.equal(cotEvent.ce, 0);
    assert.equal(cotEvent.le, 999999);
    assert.equal(cotEvent.hae, 999999);
    assert.equal(cotEvent.sendTime, "1679523823195");
    assert.deepEqual(
      decodeCOT(convert({ cotEvent })[0]).event._attributes,
      cot.event._attributes
    );
  });

  it("uses typed fields for complete elements and unwrapped XML for extensions", () => {
    const [, meshOut] = convert(testXML);
    const { detail } = decodeCOT(meshOut).cotEvent;
    assert.equal(detail.xmlDetail, testProtoJSON.cotEvent.detail.xmlDetail);
    assert.equal(detail.contact, undefined);
    assert.deepEqual(detail.group, testProtoJSON.cotEvent.detail.group);
    assert.deepEqual(detail.takv, testProtoJSON.cotEvent.detail.takv);
    assert.deepEqual(
      detail.precisionLocation,
      testProtoJSON.cotEvent.detail.precisionLocation
    );
    assert.equal(detail.status.battery, 100);
    assert.equal(detail.track.course, 207.2594673459405);
    const reconstructed = decodeCOT(convert(decodeCOT(meshOut))[0]).event
      .detail;
    assert.equal(reconstructed.track._attributes.speed, "0");
    assert.deepEqual(reconstructed.contact, testJSON.event.detail.contact);
  });

  it("keeps a simple contact typed and omits empty xmlDetail", () => {
    const [, meshOut] = convert(eventWith('<contact callsign="A &amp; B"/>'));
    assert.deepEqual(decodeCOT(meshOut).cotEvent.detail, {
      contact: { callsign: "A & B" },
    });
  });

  it("restores zero-valued proto3 scalars on the first output", () => {
    const [, meshOut] = convert(
      eventWith('<track speed="0" course="0"/><status battery="0"/>')
    );
    const [json] = convert(meshOut);
    assert.deepEqual(json.cotEvent.detail.track, { speed: 0, course: 0 });
    assert.equal(json.cotEvent.detail.status.battery, 0);
  });

  it("leaves unmappable numeric attributes in the opaque fragment", () => {
    const fragment =
      '<track speed="unknown" course="1"/><status battery="-1"/>';
    const [, meshOut] = convert(eventWith(fragment));
    assert.deepEqual(decodeCOT(meshOut).cotEvent.detail, {
      xmlDetail: fragment,
    });
  });

  it("accepts exactly 1 MiB of XML when the framed outputs fit", () => {
    const xml = eventWith("");
    const padded = xml.padEnd(MAX_BYTES, " ");
    assert.equal(convert(padded)[0].event._attributes.uid, "TEST-UID");
    assert.match(handlePayload(padded + " ").error.message, /1 MiB/);
  });

  it("round-trips repeated extensions, Unicode, escaping, CDATA and partial tags", () => {
    const xml = eventWith(
      "<remarks>West &amp; &lt;east&gt; café</remarks>" +
        '<link uid="A&amp;B"/><link uid="两"/><custom><value><![CDATA[a<b]]></value></custom>' +
        '<track speed="2"/><contact callsign="one"/><contact callsign="two"/>'
    );
    const [json, , streamOut] = convert(xml);
    const proto = decodeCOT(streamOut);
    assert.equal(proto.cotEvent.detail.track, undefined);
    assert.equal(proto.cotEvent.detail.contact, undefined);
    assert.equal(json.event.detail.link[1]._attributes.uid, "两");
    assert.equal(json.event.detail.remarks._text, "West & <east> café");
    for (const value of [json, proto]) {
      assert.deepEqual(
        decodeCOT(convert(value)[0]).event.detail,
        json.event.detail
      );
    }
  });

  it("prefers opaque extensions over duplicate typed fields", () => {
    const proto = structuredClone(testProtoJSON);
    proto.cotEvent.detail.contact = { callsign: "not used" };
    const [xml] = convert(proto);
    assert.deepEqual(
      decodeCOT(xml).event.detail.contact,
      testJSON.event.detail.contact
    );
  });
});

describe("invalid inputs fail atomically", () => {
  const circular = { event: {} };
  circular.event.detail = circular;
  const badDetail = structuredClone(testProtoJSON);
  badDetail.cotEvent.detail.xmlDetail = "<broken>";
  const badTimestamp = structuredClone(testProtoJSON);
  badTimestamp.cotEvent.sendTime = "not a timestamp";
  const badPoint = structuredClone(testJSON);
  badPoint.event.point._attributes.lat = Infinity;
  const badTrack = structuredClone(testProtoJSON);
  badTrack.cotEvent.detail.track.speed = NaN;
  const malformedFragment = Buffer.concat([
    mesh.subarray(0, 4),
    Buffer.from([body[1] + 7]),
    body.subarray(2),
    Buffer.from([0x7a, 5, 0x0a, 3, 0x3c, 0x78, 0x3e]),
  ]);
  const negatives = [
    ["missing payload", undefined],
    ["null", null],
    ["number", 42],
    ["array", []],
    ["empty object", {}],
    ["empty string", ""],
    ["empty buffer", Buffer.alloc(0)],
    ["invalid UTF-8", Buffer.from([0xff])],
    ["non-XML", "not an event"],
    ["wrong root", "<not-event/>"],
    ["mismatched tags", "<event><point></event>"],
    ["truncated XML", testXML.slice(0, -1)],
    ["two XML roots", testXML + "<extra/>"],
    ["DOCTYPE", testXML.replace("<event ", "<!DOCTYPE event><event ")],
    ["no point", testXML.replace(/<point[^>]*>/, "")],
    ["two points", testXML.replace("<point ", "<point/><point ")],
    ["no uid", testXML.replace('uid="TEST-UID"', "")],
    ["bad time", testXML.replace(/time="[^"]+"/, 'time="wrong"')],
    ["invalid latitude", testXML.replace("37.7608736", "91")],
    ["trailing junk in longitude", testXML.replace("-122.4999468", "1x")],
    ["non-finite point", badPoint],
    ["invalid xmlDetail", badDetail],
    ["malformed xmlDetail in a v1 frame", malformedFragment],
    ["invalid typed track", badTrack],
    ["invalid protobuf timestamp", badTimestamp],
    ["circular object", circular],
    ["deep XML", eventWith("<n>".repeat(70) + "</n>".repeat(70))],
    ["oversized string", "é".repeat(MAX_BYTES / 2 + 1)],
    ["oversized buffer", Buffer.alloc(MAX_BYTES + 1, 191)],
    ["oversized object", { ...testJSON, extra: "x".repeat(MAX_BYTES) }],
    ["missing header", body],
    ["incomplete header", Buffer.from([191])],
    ["empty mesh", mesh.subarray(0, 3)],
    ["wrong mesh version", Buffer.from([191, 2, 191, 10, 0])],
    ["truncated varint", Buffer.from([191, 128])],
    ["overlong varint", Buffer.concat([Buffer.from([191, 169, 0]), body])],
    ["zero length stream", Buffer.from([191, 0])],
    ["truncated stream", stream.subarray(0, -1)],
    ["extra stream byte", Buffer.concat([stream, Buffer.from([0])])],
    ["concatenated streams", Buffer.concat([stream, stream])],
    ["truncated mesh", mesh.subarray(0, -1)],
    ["invalid protobuf", Buffer.from("bf01bfff", "hex")],
    ["missing event and control", Buffer.from("bf01bf1801", "hex")],
    ["empty event", Buffer.from("bf01bf1200", "hex")],
  ];
  for (const [name, value] of negatives) {
    it(name, () => {
      const result = handlePayload(value);
      assert.ok(result.error instanceof Error);
      assert.match(result.error.message, /Invalid TAK payload/);
      assert.equal(result.payload, undefined);
    });
  }
  it("rejects every incomplete prefix of a known event frame", () => {
    for (const frame of [mesh, stream]) {
      for (let i = 0; i < frame.length; i++) {
        assert.ok(
          handlePayload(frame.subarray(0, i)).error instanceof Error,
          "prefix length " + i
        );
      }
    }
  });
});
