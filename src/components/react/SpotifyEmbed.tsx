type Props = {
  id: string;
  title: string;
  edition: string;
  description: string;
};

/** Reproductor de Spotify con el mismo marcado y dimensiones que la playlist destacada. */
export default function SpotifyEmbed({ id, title, edition, description }: Props) {
  return (
    <article className="feature-playlist" data-reveal>
      <div className="feature-playlist__body">
        <p className="eyebrow">{edition}</p>
        <h3 className="h2">{title}</h3>
        <p className="feature-playlist__text">{description}</p>
      </div>
      <iframe
        className="feature-playlist__embed"
        title={`Playlist de Spotify: ${title} ${edition}`}
        src={`https://open.spotify.com/embed/playlist/${id}?utm_source=generator&theme=0`}
        loading="lazy"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </article>
  );
}
