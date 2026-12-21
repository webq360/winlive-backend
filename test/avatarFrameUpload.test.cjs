const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');
const { cloudinary, uploadToCloudinary } = require('../src/config/cloudinary');

test('avatar frame uploads preserve GIF and SVGA formats', async () => {
  const original = cloudinary.uploader.upload_stream;
  const options = [];
  cloudinary.uploader.upload_stream = (opts, callback) => {
    options.push(opts);
    return new Writable({
      write(_chunk, _encoding, done) { done(); },
      final(done) {
        callback(null, { resource_type: opts.resource_type, public_id: opts.public_id || 'frame', secure_url: 'https://example.test/frame' });
        done();
      },
    });
  };
  try {
    for (const name of ['frame.gif', 'frame.svga']) {
      await uploadToCloudinary({ originalname: name, mimetype: 'application/octet-stream', buffer: Buffer.from('test') }, 'store/avatar_frame');
    }
    assert.equal(options[0].resource_type, 'image');
    assert.equal(options[0].format, undefined);
    assert.equal(options[0].transformation, undefined);
    assert.equal(options[1].resource_type, 'raw');
    assert.match(options[1].public_id, /\.svga$/);
  } finally {
    cloudinary.uploader.upload_stream = original;
  }
});
