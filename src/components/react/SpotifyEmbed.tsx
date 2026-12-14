import { useState } from 'react';
import Icon from './Icon';

type Props = {
  id: string;
  title: string;
  edition: string;
  description: string;
  cover: { src: string; srcset?: string };
};

/** Carga el reproductor de Spotify solo cuando el usuario lo pide (sin cookies de terceros antes). */
export default function SpotifyEmbed({ id, title, edition, description, cover }: Props) {
  const [load, setLoad] = useState(false);
  return (
    <article className="feature-playlist" data-reveal>
      <div className="feature-playlist__body">
        <p className="eyebrow">{edition}</p>
        <h3 className="h2">{title}</h3>
        <p className="feature-playlist__text">{description}</p>
      </div>
      {load ? (
        <iframe
          className="feature-playlist__embed"
          title={`Playlist de Spotify: ${title} ${edition}`}
          src={`https://open.spotify.com/embed/playlist/${id}?utm_source=generator&theme=0`}
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <div className="feature-playlist__embed feature-playlist__preview">
          <img src={cover.src} srcSet={cover.srcset} sizes="(min-width: 900px) 40vw, 100vw" alt={`Portada de ${title}, ${edition}`} loading="lazy" decoding="async" />
          <div className="playlist__overlay">
            <button type="button" className="play-round" onClick={() => setLoad(true)} aria-label={`Cargar y escuchar ${title} ${edition} en Spotify`}>
              <Icon name="play" size={26} />
            </button>
            <p className="playlist__note">Al pulsar se cargará el reproductor de Spotify</p>
          </div>
        </div>
      )}
    </article>
  );
}
