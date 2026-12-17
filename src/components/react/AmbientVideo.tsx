import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

type Props = { src: string; className?: string };

/**
 * Vídeo decorativo de fondo. No se reproduce si el usuario prefiere movimiento reducido
 * e incluye un botón de pausa (WCAG 2.2.2: pausar, detener, ocultar).
 */
export default function AmbientVideo({ src, className }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const wantsPlay = useRef(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;

    // El silencio se declara también en el HTML para que el navegador lo conozca
    // antes de que React hidrate el componente.
    v.muted = true;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    const saveData = (navigator as any).connection?.saveData;

    const startPlayback = () => {
      if (!wantsPlay.current || document.hidden || !v.paused) return;
      v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    };

    if (!reduce.matches && !saveData) {
      wantsPlay.current = true;
      // Activa el autoplay nativo y conserva el intento explícito como respaldo.
      v.autoplay = true;
      startPlayback();
    }

    // Si el primer intento llega antes de que el vídeo esté listo, vuelve a intentarlo.
    v.addEventListener('canplay', startPlayback);
    const onVis = () => {
      if (document.hidden) v.pause();
      else startPlayback();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      v.removeEventListener('canplay', startPlayback);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      wantsPlay.current = true;
      v.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      wantsPlay.current = false;
      v.autoplay = false;
      v.pause();
      setPlaying(false);
    }
  };

  return (
    <>
      <video
        ref={ref}
        className={className}
        src={src}
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        tabIndex={-1}
        onLoadedData={(event) => event.currentTarget.classList.add('is-ready')}
      />
      <button type="button" className="ambient-toggle" onClick={toggle} aria-label={playing ? 'Pausar vídeo de fondo' : 'Reproducir vídeo de fondo'}>
        <Icon name={playing ? 'pause' : 'play'} size={14} />
      </button>
    </>
  );
}
