## TAK Node

| ![TAK Node](nodes/tak_node.png) |
| :-- |
| The TAK Node allows TAK data in any format to be encoded, decoded and transformed between any TAK format. |

| ![TAK Node Input](nodes/tak_node-input.png) |
| :-- |
| TAK Node input accepts CoT as a JavaScript Object (JSON), String or Buffer. |

| ![TAK Node Output 1 (CoT XML or JSON)](nodes/tak_node-output1.png) |
| :-- |
| TAK Node Output 1 returns either CoT as JSON or String, depending on Input. |

| ![TAK Node Output 2 (Multicast Protobuf)](nodes/tak_node-output2.png) |
| :-- |
| TAK Node Output 2 returns CoT as a TAK Protocol Version 1 Mesh encoded Protobuf Buffer. |

| ![TAK Node Output 3 (Stream Protobuf)](nodes/tak_node-output3.png) |
| :-- |
| TAK Node Output 3 returns CoT as a TAK Protocol Version 1 Stream encoded Protobuf Buffer. |

## TAK2WorldMap Node

| ![TAK2WorldMap Node](nodes/tak2wm_node.png) |
| :-- |
| The TAK2WorldMap Node accepts Cot in any format and outputs Node-RED WorldMap ([RedMap](https://github.com/dceejay/RedMap)) JSON, ready for use by the Worldmap Node. |

## Input and error handling

Send one complete message per input. For TCP, reassemble split frames and
separate concatenated frames upstream. Both nodes accept UTF-8 CoT XML
(string or Buffer), compact CoT objects (`event._attributes`), TAK v1 JSON
(`cotEvent`), and mesh or length-prefixed stream Buffers.

The first `tak` output is compact CoT JSON for XML input, protobuf JSON for
framed input, or XML for object input. Outputs two and three are always
mesh and stream Buffers, respectively. Extra or repeated detail elements
travel as XML fragments in `cotEvent.detail.xmlDetail`. A control-only
frame can be reframed by `tak` but has no point for `tak2wm`.

XML and binary messages are limited to 1 MiB, including any framing.
Object inputs are checked for size and nesting before serialization.
XML is limited to 64 levels and 32,768 elements, and DTDs are not supported.
Invalid, incomplete or oversized inputs produce a catchable Node-RED error
with the original message and no partial outputs. Connect a Catch node scoped
to `tak` or `tak2wm` to handle these errors.
