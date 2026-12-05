// The short "How?" guides of the first-run setup and the Devices sheets (board firstrun.js TUT): a title, an
// optional "do I need it?" box and the steps, each a line and its small print.
export type GuideId = "local" | "grimmory" | "phone" | "tailscale" | "code" | "notfound";
export type Guide = { h: string; need: [string, string] | null; steps: [string, string][] };

export const GUIDES: Record<GuideId, Guide> = {
  local: {
    h: "Adding your books",
    need: null,
    steps: [
      ["Keep your books in one folder", "Subfolders are fine: Katana looks inside them. EPUB, PDF, CBZ, CBR, MOBI and DjVu all open."],
      ["Choose that folder here", "You can add more folders later in Settings › Library."],
      ["Katana reads them in the background", "A big library takes a few minutes. New files you drop in the folder show up by themselves."],
    ],
  },
  grimmory: {
    h: "Connecting a Grimmory server",
    need: ["Do I need it?", "Only if you already run Grimmory, a book server on your own computer or online. Katana works fine without it."],
    steps: [
      ["Open Grimmory in your browser", "On the computer or server where it runs."],
      ["Copy the address from the browser's address bar", "It looks like http://192.168.1.20:6060 at home, or your own web address."],
      ["Paste it here and sign in", "Use the same username and password you use for Grimmory."],
    ],
  },
  phone: {
    h: "Linking your phone",
    need: null,
    steps: [
      ["Install Katana on your phone", "Android for now."],
      ["Put the phone on the same Wi-Fi as this PC", "That's all it needs at home. No account, no internet needed."],
      ["On the phone, pick “Katana Desk on my PC” and type the code", "The phone finds this PC by itself. Your books and your place stay the same on both."],
    ],
  },
  tailscale: {
    h: "Reading away from home",
    need: ["Do I need Tailscale?", "Only to reach this PC from outside your home Wi-Fi: at work, travelling, on mobile data. At home you don't."],
    steps: [
      ["Install Tailscale on this PC and on your phone", "From tailscale.com or the phone's app store. It's free for personal use."],
      ["Sign in with the same account on both", "Google, Microsoft or Apple sign-in all work. Leave it switched on."],
      ["That's it", "Katana finds the Tailscale address by itself and uses it whenever the phone isn't on your home Wi-Fi."],
    ],
  },
  code: {
    h: "Where's the code?",
    need: null,
    steps: [
      ["On the PC, open Katana Desk", "In the sidebar, under Devices: Link a device. (The first-run setup on the PC shows it too.)"],
      ["Type the 6 digits here", "A code is good for 5 minutes and links one device."],
    ],
  },
  notfound: {
    h: "Not finding your PC?",
    need: null,
    steps: [
      ["Check the phone is on the same Wi-Fi as the PC", "Mobile data or a guest network can't see the PC."],
      ["Check Katana Desk is open on the PC", "Or running in the tray. Settings › Sync on this Wi-Fi must be on."],
      ["Away from home?", "Then both need Tailscale. Tap How? under “Away from home”."],
    ],
  },
};

export const isGuide = (v: unknown): v is GuideId => typeof v === "string" && v in GUIDES;
