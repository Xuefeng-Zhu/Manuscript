// Development only: runs the real app with a looping demo video as its camera.
const setup = document.getElementById('test-setup')
const button = document.getElementById('test-start')
const error = document.getElementById('test-error')
const indicator = document.getElementById('test-source')
const video = indicator.querySelector('video')

function canvasStream() {
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const context = canvas.getContext('2d')
  const draw = () => {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    requestAnimationFrame(draw)
  }
  draw()
  return canvas.captureStream(30)
}

const liveTrack = stream => stream.getVideoTracks().find(track => track.readyState === 'live')

function openSource() {
  let stream = video.captureStream?.()
  return () => {
    if (!stream || !liveTrack(stream)) stream = canvasStream()
    const track = liveTrack(stream)
    if (!track) throw new DOMException('The test video has no live track.', 'NotReadableError')
    // The app stops its tracks when it closes the camera, so it only gets clones.
    return new MediaStream([track.clone()])
  }
}

button.addEventListener('click', async () => {
  button.disabled = true
  error.textContent = ''
  try {
    if (!import.meta.env.DEV) throw new Error('This page only works in development.')
    if (!navigator.mediaDevices) throw new Error('Open this page on localhost.')
    indicator.hidden = false
    await video.play()
    const camera = openSource()
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => camera(),
    })
    await import('/src/main.jsx')
    setup.remove()
  } catch (err) {
    video.pause()
    indicator.hidden = true
    button.disabled = false
    error.textContent = 'Couldn’t start the test. ' + err.message
  }
})
