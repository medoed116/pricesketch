export function installAlertSound() {
  const status = document.querySelector<HTMLElement>('#alert-sound-status')!;
  let context: AudioContext | undefined;
  let pending = false;

  let nextTime = 0;
  function play(audio: AudioContext): void {
    const start = audio.currentTime;
    if (start < nextTime) return;
    nextTime = start + 1;
    for (const offset of [0, 0.32, 0.64]) {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = 740;
      gain.gain.setValueAtTime(0, start + offset);
      gain.gain.linearRampToValueAtTime(0.48, start + offset + 0.01);
      gain.gain.setValueAtTime(0.48, start + offset + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, start + offset + 0.27);
      tone.connect(gain).connect(audio.destination);
      tone.start(start + offset);
      tone.stop(start + offset + 0.27);
    }
  }

  async function resume(test = false): Promise<void> {
    const timeout = test ? window.setTimeout(() => { status.textContent = 'Браузер пока не разрешил звук.'; }, 1500) : undefined;
    try {
      context ??= new AudioContext();
      if (test) status.textContent = 'Включаем звук…';
      if (context.state !== 'running') await context.resume();
      if (context.state !== 'running') {
        if (test) status.textContent = 'Браузер пока не разрешил звук.';
        return;
      }
      if (pending || test) play(context);
      pending = false;
      if (test) status.textContent = 'Тестовый сигнал воспроизведён.';
    } catch {
      if (test) status.textContent = 'Браузер не смог включить звук.';
    } finally {
      window.clearTimeout(timeout);
    }
  }

  const unlock = () => { void resume(); };
  document.addEventListener('click', unlock, { capture: true, once: true });
  // Safari может приостановить звук после сворачивания приложения или блокировки экрана.
  document.addEventListener('click', () => { if (pending) unlock(); }, { capture: true });
  document.querySelector('#alert-test-sound')!.addEventListener('click', () => void resume(true));
  return {
    unlock,
    signal(): void {
      pending = true;
      if (context) unlock();
    },
  };
}
