export interface PricingInnerInterface {
  current: string;
  month_price: number;
  year_price: number;
  channel?: number;
  posts_per_month: number;
  team_members: boolean;
  community_features: boolean;
  featured_by_gitroom: boolean;
  ai: boolean;
  import_from_channels: boolean;
  image_generator?: boolean;
  image_generation_count: number;
  generate_videos: number;
  clipping_minutes: number;
  automation_runs: number; // comment automation runs a month, one run is one person answered on one post
  public_api: boolean;
  webhooks: number;
  autoPost: boolean;
  // Plans can bill per brand: a brand is a business or an agency client, with
  // one account per network, so a plan of N brands takes N accounts of each
  // network. Undefined: no brand limit (upstream plans)
  brands?: number;
  // the name shown to customers
  name?: string;
}
export interface PricingInterface {
  [key: string]: PricingInnerInterface;
}
// Prices are in FCFA (XOF), a year costs 10 months. Every plan has every
// feature, plans only differ by their number of brands.
export const PLAN_CURRENCY = 'XOF';

export const pricing: PricingInterface = {
  FREE: {
    current: 'FREE',
    name: 'Free',
    month_price: 0,
    year_price: 0,
    brands: 0,
    channel: 0,
    image_generation_count: 0,
    posts_per_month: 0,
    team_members: false,
    community_features: false,
    featured_by_gitroom: false,
    ai: false,
    import_from_channels: false,
    image_generator: false,
    public_api: false,
    webhooks: 0,
    autoPost: false,
    generate_videos: 0,
    clipping_minutes: 0,
    automation_runs: 0,
  },
  STANDARD: {
    current: 'STANDARD',
    name: 'Solo',
    month_price: 4900,
    year_price: 49000,
    brands: 1,
    channel: 10,
    posts_per_month: 1000000,
    image_generation_count: 100,
    team_members: true,
    ai: true,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    webhooks: 10,
    autoPost: true,
    generate_videos: 10,
    clipping_minutes: 120,
    automation_runs: 3000,
  },
  PRO: {
    current: 'PRO',
    name: 'Pro',
    month_price: 14900,
    year_price: 149000,
    brands: 5,
    channel: 50,
    posts_per_month: 1000000,
    image_generation_count: 100,
    team_members: true,
    ai: true,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    webhooks: 10,
    autoPost: true,
    generate_videos: 10,
    clipping_minutes: 120,
    automation_runs: 3000,
  },
  ULTIMATE: {
    current: 'ULTIMATE',
    name: 'Agency',
    month_price: 34900,
    year_price: 349000,
    brands: 15,
    channel: 150,
    posts_per_month: 1000000,
    image_generation_count: 100,
    team_members: true,
    ai: true,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    webhooks: 10,
    autoPost: true,
    generate_videos: 10,
    clipping_minutes: 120,
    automation_runs: 3000,
  },
  // not offered, kept for the code paths and rows that still name it
  TEAM: {
    current: 'TEAM',
    name: 'Pro',
    month_price: 14900,
    year_price: 149000,
    brands: 5,
    channel: 50,
    posts_per_month: 1000000,
    image_generation_count: 100,
    team_members: true,
    ai: true,
    community_features: false,
    featured_by_gitroom: false,
    import_from_channels: true,
    image_generator: true,
    public_api: true,
    webhooks: 10,
    autoPost: true,
    generate_videos: 10,
    clipping_minutes: 120,
    automation_runs: 3000,
  },
};

// The plans customers can subscribe to, in display order
export const offeredTiers = ['STANDARD', 'PRO', 'ULTIMATE'];
