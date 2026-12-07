export const hackathonSources = [
  {
    id: "devfolio",
    name: "Devfolio",
    url: "https://devfolio.co/hackathons",
    region: "both",
    feed: true,
    description:
      "Community and campus hackathons, with strong coverage across India.",
  },
  {
    id: "unstop",
    name: "Unstop",
    url: "https://unstop.com/hackathons",
    region: "india",
    feed: true,
    description:
      "Indian college, company, and national hackathons. Check student and team eligibility.",
  },
  {
    id: "devpost",
    name: "Devpost",
    url: "https://devpost.com/hackathons",
    region: "both",
    feed: true,
    description:
      "Company-sponsored and community hackathons across AI, software, and social impact.",
  },
  {
    id: "mlh",
    name: "Major League Hacking",
    url: "https://www.mlh.com/seasons/2027/events",
    region: "both",
    feed: true,
    description:
      "The student hackathon season calendar. Only online events outside India enter this catalog.",
  },
  {
    id: "allhackathons",
    name: "All Hackathons",
    url: "https://allhackathons.com/hackathons/",
    region: "both",
    feed: true,
    description:
      "An independent hackathon tracker for open and upcoming events.",
  },
  {
    id: "ethglobal",
    name: "ETHGlobal",
    url: "https://ethglobal.com/events",
    region: "both",
    feed: true,
    description:
      "Ethereum hackathons and online build events. Meetups and conferences are excluded.",
  },
  {
    id: "wemakedevs",
    name: "WeMakeDevs",
    url: "https://www.wemakedevs.org/hackathons",
    region: "both",
    feed: true,
    description:
      "Community build sprints, developer-tool hackathons, and AI challenges.",
  },
  {
    id: "hackerearth",
    name: "HackerEarth",
    url: "https://www.hackerearth.com/challenges/hackathon/",
    region: "both",
    feed: false,
    description:
      "Enterprise and community hackathons. Browse the organizer's current challenge list.",
  },
  {
    id: "hack2skill",
    name: "Hack2skill",
    url: "https://hack2skill.com/",
    region: "india",
    feed: false,
    description:
      "Indian developer campaigns, hackathons, and industry innovation programs.",
  },
  {
    id: "devnovate",
    name: "Devnovate",
    url: "https://devnovate.co/",
    region: "india",
    feed: false,
    description: "Community hackathons and student innovation events.",
  },
  {
    id: "dorahacks",
    name: "DoraHacks",
    url: "https://dorahacks.io/hackathon",
    region: "international",
    feed: false,
    description:
      "Web3 hackathons and global builder programs. Check the online format on each event.",
  },
  {
    id: "hackquest",
    name: "HackQuest",
    url: "https://www.hackquest.io/hackathons",
    region: "international",
    feed: false,
    description:
      "Web3 and developer ecosystem hackathons and learning programs.",
  },
  {
    id: "taikai",
    name: "TAIKAI",
    url: "https://taikai.network/hackathons",
    region: "international",
    feed: false,
    description:
      "Open innovation challenges and global hackathons, with event-specific eligibility.",
  },
  {
    id: "encode",
    name: "Encode Club",
    url: "https://www.encodeclub.com/",
    region: "international",
    feed: false,
    description: "Technical AI and Web3 hackathons with educational support.",
  },
  {
    id: "lablab",
    name: "Starfield Labs / lablab.ai",
    url: "https://starfieldlabs.ai/events",
    region: "international",
    feed: false,
    description:
      "The successor to lablab.ai's AI builder events. Check the current event schedule.",
  },
  {
    id: "colosseum",
    name: "Colosseum",
    url: "https://www.colosseum.com/",
    region: "international",
    feed: false,
    description:
      "Solana's online hackathons, builder competitions, and accelerator programs.",
  },
  {
    id: "hackathoncom",
    name: "Hackathon.com",
    url: "https://www.hackathon.com/",
    region: "both",
    feed: false,
    description:
      "A worldwide event directory; select online participation for events outside India.",
  },
  {
    id: "sih",
    name: "Smart India Hackathon",
    url: "https://www.sih.gov.in/",
    region: "india",
    feed: false,
    description:
      "Official national student hackathon information, problem statements, and announcements.",
  },
  {
    id: "mygov",
    name: "Innovate India / MyGov",
    url: "https://innovateindia.mygov.in/",
    region: "india",
    feed: false,
    description:
      "Government innovation programs, including hackathons and other competitions.",
  },
  {
    id: "techgig",
    name: "TechGig",
    url: "https://www.techgig.com/challenge",
    region: "india",
    feed: false,
    description:
      "Coding and company challenges; check which listings use a hackathon format.",
  },
  {
    id: "datahack",
    name: "Analytics Vidhya DataHack",
    url: "https://www.analyticsvidhya.com/datahack/",
    region: "both",
    feed: false,
    description: "Data science hackathons and machine-learning competitions.",
  },
  {
    id: "machinehack",
    name: "MachineHack",
    url: "https://machinehack.com/",
    region: "both",
    feed: false,
    description:
      "AI and machine-learning hackathons, including competitive data science.",
  },
  {
    id: "kaggle",
    name: "Kaggle Competitions",
    url: "https://www.kaggle.com/competitions",
    region: "international",
    feed: false,
    description:
      "Related online data science competitions; these are not all hackathons.",
  },
  {
    id: "devchallenges",
    name: "DEV Challenges",
    url: "https://dev.to/challenges",
    region: "international",
    feed: false,
    description:
      "Online community software challenges with published rules and submission windows.",
  },
  {
    id: "spaceapps",
    name: "NASA Space Apps",
    url: "https://www.spaceappschallenge.org/",
    region: "both",
    feed: false,
    description:
      "Official global space and science hackathon. Verify local or virtual participation.",
  },
  {
    id: "hackclub",
    name: "Hack Club",
    url: "https://hackclub.com/",
    region: "both",
    feed: false,
    description:
      "Teen maker programs and hackathons. Age and attendance requirements vary.",
  },
] as const;

export type HackathonSourceId = (typeof hackathonSources)[number]["id"];
export const automaticSourceIds = hackathonSources
  .filter((source) => source.feed)
  .map((source) => source.id);
export function sourceName(id: string) {
  return hackathonSources.find((source) => source.id === id)?.name ?? id;
}
