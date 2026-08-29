function createAudioController() {
  const context = wx.createInnerAudioContext()
  if (wx.setInnerAudioOption) {
    wx.setInnerAudioOption({ obeyMuteSwitch: false })
  } else {
    context.obeyMuteSwitch = false
  }

  function play(source, playbackRate) {
    if (!source) return
    if (context.src && !context.paused) context.stop()
    context.src = source
    context.playbackRate = playbackRate || 1
    context.play()
  }

  function stop() {
    context.stop()
  }

  function destroy() {
    context.destroy()
  }

  return { context, destroy, play, stop }
}

module.exports = { createAudioController }
