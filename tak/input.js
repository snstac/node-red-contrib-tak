/* SPDX-License-Identifier: Apache-2.0 */
"use strict";

// A conversion either sends its complete result or reports one catchable error.
module.exports = function onInput(node, convert) {
  node.on("input", function (msg, send, done) {
    try {
      const result = convert(msg);
      if (send) {
        send(result);
      } else {
        node.send(result);
      }
      node.status({ fill: "green", shape: "dot", text: "Processed" });
    } catch (error) {
      node.status({ fill: "red", shape: "ring", text: "Invalid TAK input" });
      if (done) {
        done(error);
      } else {
        node.error(error, msg);
      }
      return;
    }
    if (done) {
      done();
    }
  });
};
