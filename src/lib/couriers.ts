// Couriers to pick from when one can't be told from the number, by 17TRACK's own keys
// (https://res.17track.net/asset/carrier/info/apicarrier.all.json). It knows thousands more by itself.
export const COURIERS: { key: number; name: string }[] = [
  { key: 9051, name: "An Post" },
  { key: 100142, name: "DPD Ireland" },
  { key: 100068, name: "Fastway Ireland" },
  { key: 190094, name: "4PX" },
  { key: 100309, name: "Amazon Shipping (UK)" },
  { key: 190271, name: "Cainiao" },
  { key: 3011, name: "China Post" },
  { key: 101266, name: "DHL" },
  { key: 100001, name: "DHL Express" },
  { key: 7041, name: "DHL Germany" },
  { key: 100007, name: "DPD Germany" },
  { key: 100010, name: "DPD UK" },
  { key: 100331, name: "Evri" },
  { key: 100003, name: "FedEx" },
  { key: 100005, name: "GLS" },
  { key: 100462, name: "InPost (UK)" },
  { key: 11033, name: "Parcelforce" },
  { key: 14041, name: "PostNL" },
  { key: 11031, name: "Royal Mail" },
  { key: 100012, name: "SF Express" },
  { key: 100002, name: "UPS" },
  { key: 21051, name: "USPS" },
  { key: 190012, name: "Yanwen" },
  { key: 190008, name: "YunExpress" },
];

const NAMES = new Map(COURIERS.map(({ key, name }) => [key, name]));

/** Ours where there is one: 17TRACK writes "DPD (IE)" and "EVRi". */
export const courierName = (key: number | null, theirs = ""): string => (key !== null && NAMES.get(key)) || theirs;
