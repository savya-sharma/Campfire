/**
 * Small glass pill (bottom-right) showing the sound state.
 * Browsers block audio until the user interacts, so the first click / tap /
 * key press anywhere starts the sound; afterwards the pill toggles mute.
 */
export function createAudioStatus(audio) {
  const pill = document.createElement('button');
  pill.id = 'audio-status';
  pill.type = 'button';
  pill.innerHTML = '<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="label"></span>';
  document.body.appendChild(pill);
  const label = pill.querySelector('.label');

  const TEXT = {
    idle: 'Click anywhere for sound',
    starting: 'Starting sound…',
    on: 'Sound on',
    muted: 'Muted',
  };

  const unsubscribe = audio.onStatus((status) => {
    pill.dataset.status = status;
    label.textContent = TEXT[status];
    pill.setAttribute('aria-label', status === 'on' ? 'Mute sound' : status === 'muted' ? 'Unmute sound' : 'Enable sound');
  });

  pill.addEventListener('click', (event) => {
    event.stopPropagation();
    if (audio.status === 'idle') audio.start();
    else if (audio.status !== 'starting') audio.toggleMute();
  });

  // First interaction anywhere starts the audio (once).
  const firstGesture = () => {
    audio.start();
    window.removeEventListener('pointerdown', firstGesture);
    window.removeEventListener('keydown', firstGesture);
  };
  window.addEventListener('pointerdown', firstGesture);
  window.addEventListener('keydown', firstGesture);

  return {
    dispose() {
      unsubscribe();
      window.removeEventListener('pointerdown', firstGesture);
      window.removeEventListener('keydown', firstGesture);
      pill.remove();
    },
  };
}
