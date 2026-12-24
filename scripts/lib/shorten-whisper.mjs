/**
 * Let a published Whisper encoder accept less than 30 seconds of sound.
 *
 * The file adds a fixed table of 1,500 positions to the sound, so it only takes
 * a full 30-second window. This inserts three small steps that use as many of
 * those positions as the sound needs. No weight changes, and a full window
 * gives the same answer as before.
 *
 * An ONNX file is a protobuf message. Only the parts that change are rewritten.
 */
const TABLE = 'embed_positions.weight';
const GRAPH = 7;
const NODE = 1;
const INITIALIZER = 5;

function varint(n) {
  const out = [];
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128);
  return Buffer.from([...out, n]);
}
const field = (id, body) => Buffer.concat([varint(id * 8 + 2), varint(body.length), body]);
const text = (id, value) => field(id, Buffer.from(value));

/** The top-level fields of a message: number, whole bytes, and the body when it has one. */
function* fields(bytes) {
  let at = 0;
  const number = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const b = bytes[at++];
      value += (b & 127) * scale;
      if (b < 128) return value;
    }
  };
  while (at < bytes.length) {
    const start = at;
    const key = number();
    const kind = key % 8;
    let body;
    if (kind === 2) {
      const size = number();
      body = bytes.subarray(at, (at += size));
    } else if (kind === 0) number();
    else if (kind === 1) at += 8;
    else if (kind === 5) at += 4;
    else throw new Error('Unexpected model file');
    yield { id: Math.floor(key / 8), whole: bytes.subarray(start, at), body };
  }
}

const node = (type, inputs, output) =>
  field(NODE, Buffer.concat([...inputs.map((i) => text(1, i)), text(2, output), text(3, `/window/${type}`), text(4, type)]));
// TensorProto: dims [1], type INT64, one value.
const constant = (name, value) =>
  field(INITIALIZER, Buffer.concat([varint(8), varint(1), varint(16), varint(7), field(7, varint(value)), text(8, name)]));

export function shortenWhisper(model) {
  let changed = 0;
  const graph = (bytes) => {
    const out = [];
    for (const part of fields(bytes)) {
      const inputs = part.id === NODE ? [...fields(part.body)].filter((f) => f.id === 1).map((f) => f.body.toString()) : [];
      if (!inputs.includes(TABLE)) {
        out.push(part.whole);
        continue;
      }
      changed++;
      const sound = inputs.find((i) => i !== TABLE);
      out.push(
        node('Shape', [sound], 'window_shape'),
        node('Gather', ['window_shape', 'window_dim'], 'window_to'),
        node('Slice', [TABLE, 'window_from', 'window_to', 'window_axis'], 'window_positions'),
        field(NODE, Buffer.concat([...fields(part.body)].map((f) => (f.id === 1 && f.body.toString() === TABLE ? text(1, 'window_positions') : f.whole)))),
      );
    }
    return Buffer.concat([...out, constant('window_axis', 0), constant('window_from', 0), constant('window_dim', 1)]);
  };
  const made = Buffer.concat([...fields(model)].map((f) => (f.id === GRAPH ? field(GRAPH, graph(f.body)) : f.whole)));
  if (changed !== 1) throw new Error(`Expected one use of ${TABLE}, found ${changed}`);
  return made;
}
