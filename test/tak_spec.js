/* TAK Node-RED Nodes.

Copyright 2023 Sensors & Signals LLC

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

const assert = require("node:assert/strict");
const { once } = require("node:events");
const helper = require("node-red-node-test-helper");
const register = require("../tak/tak");
const onInput = require("../tak/input");
const { decodeCOT } = require("../tak/cotLib");
const {
  testXML,
  testJSON,
  testProtoJSON,
  mesh,
  stream,
} = require("./fixtures");

helper.init(require.resolve("node-red"));

async function load(type, config = {}) {
  const ids = type === "tak" ? ["first", "mesh", "stream"] : ["map"];
  await helper.load(register, [
    { id: "in", type, name: "test", ...config, wires: ids.map((id) => [id]) },
    ...ids.map((id) => ({ id, type: "helper" })),
  ]);
  const node = helper.getNode("in");
  assert.equal(node.name, "test");
  const receive = async (msg) => {
    const pending = ids.map((id) => once(helper.getNode(id), "input"));
    node.receive(msg);
    return (await Promise.all(pending)).map(([message]) => message);
  };
  return { node, receive };
}

describe("Node-RED runtime", function () {
  before(() => helper.startServer());
  afterEach(() => helper.unload());
  after(() => helper.stopServer());

  const cases = [
    ["XML", testXML, testJSON],
    ["UTF-8 buffer", Buffer.from(testXML), testJSON],
    ["CoT object", testJSON, "xml"],
    ["protobuf JSON", testProtoJSON, "xml"],
    ["mesh", mesh, "protobuf"],
    ["stream", stream, "protobuf"],
  ];

  for (const [name, payload, expected] of cases) {
    it(
      "tak: " + name + " routes three ordered outputs with the session",
      async () => {
        const { receive } = await load("tak");
        const session = { type: "tcp", id: "a" };
        const messages = await receive({ payload, _session: session });
        for (const message of messages) {
          assert.deepEqual(message._session, session);
          assert.equal(message.error, undefined);
        }
        const [first, second, third] = messages.map((msg) => msg.payload);
        assert.ok(Buffer.isBuffer(second) && Buffer.isBuffer(third));
        if (expected === "protobuf") {
          assert.equal(first.cotEvent.uid, "A");
          assert.deepEqual(second, mesh);
          assert.deepEqual(third, stream);
        } else {
          if (expected === "xml") {
            assert.equal(typeof first, "string");
            assert.deepEqual(decodeCOT(first), testJSON);
          } else {
            assert.deepEqual(first, expected);
          }
          assert.equal(second.subarray(0, 3).toString("hex"), "bf01bf");
          assert.equal(decodeCOT(second).cotEvent.uid, "TEST-UID");
          assert.deepEqual(decodeCOT(third), decodeCOT(second));
        }
      }
    );

    it(
      "tak2wm: " + name + " yields one marker and retains metadata",
      async () => {
        const { receive } = await load("tak2wm");
        const [msg] = await receive({ payload, topic: "demo" });
        assert.equal(msg.topic, "demo");
        const marker = msg.payload;
        if (expected === "protobuf") {
          assert.equal(marker.name, "A");
          assert.equal(marker.SIDC, "sfGp-----------");
          assert.equal(marker.lat, 1);
          assert.equal(marker.lon, -2);
        } else {
          assert.equal(marker.lat, 37.7608736);
          assert.equal(marker.lon, -122.4999468);
          assert.equal(marker.name, "TEST-UID");
          assert.equal(marker.callsign, "VPN User");
          assert.equal(marker.iconColor, "cyan");
          assert.equal(marker.groupRole, "Team Member");
          assert.equal(marker.battery, "100%");
          assert.equal(marker.speed, 0);
          assert.equal(marker.track, 207.2594673459405);
          assert.equal(marker.accuracy, undefined);
        }
      }
    );
  }

  it("tak reads a configured nested property", async () => {
    const { receive } = await load("tak", { property: "data.message" });
    const [output] = await receive({ data: { message: testXML } });
    assert.deepEqual(output.payload, testJSON);
  });

  it("tak2wm combines a WinTAK contact with typed fields and remarks", async () => {
    const { receive } = await load("tak2wm");
    const payload = structuredClone(testProtoJSON);
    const detail = payload.cotEvent.detail;
    detail.takv.platform = "WinTAK";
    detail.xmlDetail =
      '<contact callsign="Bravo" emailAddress="b@example.org"/><remarks>Hi &amp; bye</remarks>';
    detail.status.battery = 0;
    const [msg] = await receive({ payload });
    assert.equal(msg.payload.callsign, "Bravo");
    assert.equal(msg.payload.tooltip, "Hi & bye");
    assert.equal(msg.payload.battery, "0%");
  });

  for (const type of ["tak", "tak2wm"]) {
    it(
      type +
        " reports bad input with the original message, sends nothing and recovers",
      async () => {
        const { node, receive } = await load(type);
        const invalid = [
          null,
          "<event>",
          mesh.subarray(0, -1),
          Buffer.alloc(1048577),
          {},
        ];
        for (const payload of invalid) {
          const input = { payload };
          const error = once(node, "call:error");
          node.receive(input);
          const [call] = await error;
          assert.ok(call.args[0] instanceof Error);
          assert.equal(call.args[1], input);
        }
        assert.equal(node.error.callCount, invalid.length);
        assert.equal(node.send.callCount, 0);
        const [msg] = await receive({ payload: testXML });
        assert.ok(msg.payload);
      }
    );
  }

  it("tak2wm reports control-only frames rather than emitting a marker", async () => {
    const { node } = await load("tak2wm");
    const error = once(node, "call:error");
    node.receive({ payload: Buffer.from("bf01bf0a020801", "hex") });
    const [call] = await error;
    assert.match(call.args[0].message, /no Worldmap point/);
    assert.equal(node.send.callCount, 0);
  });
});

describe("input completion", () => {
  it("calls done once per input, with no send on failure", () => {
    let input;
    const failure = new Error("bad");
    onInput(
      {
        on: (_, fn) => {
          input = fn;
        },
        status() {},
      },
      (msg) => {
        if (!msg.payload) throw failure;
        return msg;
      }
    );
    const sent = [];
    const completed = [];
    for (const msg of [{}, { payload: "ok" }]) {
      input(
        msg,
        (result) => sent.push(result),
        (err) => completed.push(err)
      );
    }
    assert.deepEqual(completed, [failure, undefined]);
    assert.deepEqual(sent, [{ payload: "ok" }]);
  });

  it("falls back to node.error(error, msg) and node.send without callbacks", () => {
    let input;
    const errors = [];
    const sent = [];
    const node = {
      on: (_, fn) => {
        input = fn;
      },
      status() {},
      error: (...args) => errors.push(args),
      send: (msg) => sent.push(msg),
    };
    onInput(node, (msg) => decodeCOT(msg.payload));
    const invalid = { payload: "bad" };
    input(invalid);
    input({ payload: testXML });
    assert.equal(errors.length, 1);
    assert.ok(errors[0][0] instanceof Error);
    assert.equal(errors[0][1], invalid);
    assert.deepEqual(sent, [testJSON]);
  });
});
