const testXML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><event version="2.0" uid="TEST-UID" type="a-f-G-E-V-C" time="2023-03-22T22:23:43.195Z" start="2023-03-22T22:23:43.195Z" stale="2023-03-22T22:29:58.195Z" how="h-e"><point lat="37.7608736" lon="-122.4999468" hae="1.349" ce="9999999.0" le="9999999.0"/><detail><takv os="29" version="4.8.1.13 (92a3c1fe)[playstore].1679058347-CIV" device="SAMSUNG SM-G960U1" platform="ATAK-CIV"/><contact endpoint="*:-1:stcp" callsign="VPN User" sipAddress="192.168.0.54"/><uid Droid="VPN User"/><__group role="Team Member" name="Cyan"/><status battery="100"/><track course="207.2594673459405" speed="0.0"/><precisionlocation altsrc="DTED0" geopointsrc="USER"/></detail></event>`;

const testJSON = {
  _declaration: {
    _attributes: { version: "1.0", encoding: "UTF-8", standalone: "yes" },
  },
  event: {
    _attributes: {
      version: "2.0",
      uid: "TEST-UID",
      type: "a-f-G-E-V-C",
      time: "2023-03-22T22:23:43.195Z",
      start: "2023-03-22T22:23:43.195Z",
      stale: "2023-03-22T22:29:58.195Z",
      how: "h-e",
    },
    point: {
      _attributes: {
        lat: "37.7608736",
        lon: "-122.4999468",
        hae: "1.349",
        ce: "9999999.0",
        le: "9999999.0",
      },
    },
    detail: {
      takv: {
        _attributes: {
          os: "29",
          version: "4.8.1.13 (92a3c1fe)[playstore].1679058347-CIV",
          device: "SAMSUNG SM-G960U1",
          platform: "ATAK-CIV",
        },
      },
      contact: {
        _attributes: {
          endpoint: "*:-1:stcp",
          callsign: "VPN User",
          sipAddress: "192.168.0.54",
        },
      },
      uid: { _attributes: { Droid: "VPN User" } },
      __group: { _attributes: { role: "Team Member", name: "Cyan" } },
      status: { _attributes: { battery: "100" } },
      track: {
        _attributes: {
          course: "207.2594673459405",
          speed: "0.0",
        },
      },
      precisionlocation: {
        _attributes: {
          altsrc: "DTED0",
          geopointsrc: "USER",
        },
      },
    },
  },
};

const testProtoJSON = {
  cotEvent: {
    type: "a-f-G-E-V-C",
    uid: "TEST-UID",
    sendTime: "1679523823195",
    startTime: "1679523823195",
    staleTime: "1679524198195",
    how: "h-e",
    lat: 37.7608736, // double
    lon: -122.4999468, // double
    hae: "1.349", // double
    ce: "9999999.0", // double
    le: "9999999.0", // double
    detail: {
      xmlDetail:
        '<contact endpoint="*:-1:stcp" callsign="VPN User" sipAddress="192.168.0.54"/><uid Droid="VPN User"/>',
      group: { name: "Cyan", role: "Team Member" },
      precisionLocation: { geopointsrc: "USER", altsrc: "DTED0" },
      status: { battery: "100" }, // uint32
      takv: {
        device: "SAMSUNG SM-G960U1",
        platform: "ATAK-CIV",
        os: "29",
        version: "4.8.1.13 (92a3c1fe)[playstore].1679058347-CIV",
      },
      track: {
        course: "207.2594673459405", // double
        speed: "0.0", // double
      },
    },
  },
};

// Fixed TAK v1 wire vector, independent of the encoder under test:
// event type a-f-G, uid A, timestamps 1/1/2 ms, how m-g, lat 1, lon -2.
const body = Buffer.from(
  "12270a05612d662d472a01413001380140024a036d2d67" +
    "51000000000000f03f5900000000000000c0",
  "hex"
);
const mesh = Buffer.concat([Buffer.from("bf01bf", "hex"), body]);
const stream = Buffer.concat([Buffer.from("bf29", "hex"), body]);

module.exports = { testXML, testJSON, testProtoJSON, body, mesh, stream };
