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

const { worldmapEvent, cotType2SIDC } = require("./cotLib");
const onInput = require("./input");

function measurement(value) {
  const number = Number(value);
  if (Number.isFinite(number) && number !== 9999999 && number !== 999999) {
    return number;
  }
}

function marker(event) {
  const attrs = event._attributes;
  const point = event.point._attributes;
  const detail = event.detail || {};
  const contact = detail.contact && detail.contact._attributes;
  const status = detail.status && detail.status._attributes;
  const group = detail.__group && detail.__group._attributes;
  const track = detail.track && detail.track._attributes;
  const callsign = (contact && contact.callsign) || attrs.uid;
  const iconColor = group && group.name && group.name.toLowerCase();
  let icon;
  if (callsign.includes("SFPD") || attrs.uid.includes("SFPD")) {
    icon = ":cop:";
  }
  if (callsign.includes("PulsePoint") || attrs.uid.includes("PulsePoint")) {
    icon = ":rotating_light:";
  }

  const result = {
    name: callsign,
    lat: Number(point.lat),
    lon: Number(point.lon),
    cotType: attrs.type,
    lastUpdate: new Date(attrs.time).toLocaleString(),
    icon,
    tooltip: detail.remarks && detail.remarks._text,
    track: track && measurement(track.course),
    speed: track && measurement(track.speed),
    accuracy: measurement(point.ce),
    layer: attrs.type,
    groupName: group && group.name,
    groupRole: group && group.role,
    iconColor
  };
  if (iconColor) {
    result.name = attrs.uid;
    result.callsign = callsign;
    result.label = callsign;
  } else {
    result.SIDC = cotType2SIDC(attrs.type);
  }
  if (measurement(point.hae) !== undefined) {
    result.hae = point.hae;
  }
  if (status && status.battery !== undefined) {
    result.battery = status.battery + "%";
  }
  return result;
}

module.exports = function (RED) {
  function Tak2wm(config) {
    RED.nodes.createNode(this, config);
    onInput(this, function (msg) {
      msg.payload = marker(worldmapEvent(msg.payload));
      return msg;
    });
  }
  RED.nodes.registerType("tak2wm", Tak2wm);
};
