export interface LibrarySong {
  id: string;
  title: string;
  artist: string;
}

export const SONG_LIBRARY: readonly LibrarySong[] = [
  { id: "hot-wired", title: "Hot Wired", artist: "Brent Mason" },
  { id: "cliffs-of-dover", title: "Cliffs of Dover", artist: "Eric Johnson" },
  { id: "little-wing", title: "Little Wing", artist: "Jimi Hendrix" },
  { id: "sultans-of-swing", title: "Sultans of Swing", artist: "Dire Straits" },
  { id: "lenny", title: "Lenny", artist: "Stevie Ray Vaughan" },
];

export function librarySong(id: string): LibrarySong | null {
  return SONG_LIBRARY.find((song) => song.id === id) ?? null;
}
