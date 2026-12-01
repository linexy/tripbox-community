function normalizeTrainType(value: string | null | undefined) {
  return (value ?? '').trim().toUpperCase();
}

const TRAIN_TYPE_IMAGE_MAP: Record<string, string> = {
  CR200J: '/traintypes/CR200J.webp',
  CR400AF: '/traintypes/CR400AF.webp',
  CR400AFA: '/traintypes/CR400AFA.webp',
  CR400AFAS: '/traintypes/CR400AFAS.webp',
  CR400AFAZ: '/traintypes/CR400AFAZ.webp',
  CR400AFB: '/traintypes/CR400AFB.webp',
  CR400AFS: '/traintypes/CR400AFS.webp',
  CR400AFZ: '/traintypes/CR400AFZ.webp',
  CR400BF: '/traintypes/CR400BF.webp',
  CR400BFA: '/traintypes/CR400BFA.webp',
  CR400BFS: '/traintypes/CR400BFS.webp',
  CR400BFZ: '/traintypes/CR400BFZ.webp',
  CRH1AA: '/traintypes/CRH1AA.webp',
  CRH1E: '/traintypes/CRH1E.webp',
  CRH2A: '/traintypes/CRH2A.webp',
  CRH380A: '/traintypes/CRH380A.webp',
  CRH380AL: '/traintypes/CRH380AL.webp',
  CRH380B: '/traintypes/CRH380B.webp',
  CRH380BL: '/traintypes/CRH380BL.webp',
};

export function getTrainTypeImageUrl(trainType: string | null | undefined) {
  const normalized = normalizeTrainType(trainType);
  if (!normalized) {
    return null;
  }

  return TRAIN_TYPE_IMAGE_MAP[normalized] ?? null;
}
