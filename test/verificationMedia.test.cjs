const { test } = require('node:test');
const assert = require('node:assert/strict');
const { verificationMedia } = require('../../admin/lib/verificationMedia');

test('renders signed recording URLs and Cloudinary video deliveries as video', () => {
  assert.equal(verificationMedia('https://example.test/face.mp4?signature=abc').kind, 'video');
  assert.equal(verificationMedia('https://res.cloudinary.com/demo/video/upload/face').kind, 'video');
  assert.equal(verificationMedia('https://example.test/proof/123', 'guided_face_video').kind, 'video');
});

test('keeps legacy face photos and does not treat a URL query as a video extension', () => {
  assert.equal(verificationMedia('https://example.test/face.jpg').kind, 'image');
  assert.equal(verificationMedia('https://example.test/photo.jpg?label=face.mp4').kind, 'image');
});

test('missing, malformed and executable URLs are not rendered as proof', () => {
  for (const value of [undefined, '', 'not-a-url', 'javascript:alert(1)', 'data:text/html,proof']) {
    assert.equal(verificationMedia(value), null);
  }
});
