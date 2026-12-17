export type NavigationItemType = {
  label: string;
  href: string;
  isExternal?: boolean;
};

export const MAIN_NAVIGATION: NavigationItemType[] = [
  { label: 'Home', href: '/' },
  { label: 'About', href: '/about' },
  // Conferences and Programs are dropdowns, handled separately in the UI, but here are their base paths
  { label: 'Conferences', href: '/conferences' },
  { label: 'Programs', href: '/programs' }, // The route itself might not exist, but it's a structural item
  // { label: 'Media', href: '/media' },
  { label: 'Courses', href: '/courses' },
  { label: 'Chamber', href: '/chamber' },
  { label: 'Gallery', href: '/gallery' },
  { label: 'Blogs', href: '/blogs' },
  // Contact is rendered as the headphone icon button in the header actions area
];


export const CALL_TO_ACTION = {
  label: 'Register Now',
  href: '/conferences',
};

// Data for the Conferences Mega Menu
export const CONFERENCES_DATA = {
  links: [
    { label: 'All Conferences', href: '/conferences' },
    // If we had sub-routes we'd add them here, but we only have /conferences
  ]
};

// Data for the Programs Mega Menu
export const PROGRAMS_MENU = {
  associations: [
    {
      title: "School Conference Association",
      href: "/programs/school-mun-association"
    },
    {
      title: "College Conference Association",
      href: "/programs/college-mun-association"
    }
  ],
  development: [
    // {
    //   title: "Executive Board Program",
    //   href: "/programs/executive-board"
    // },
    {
      title: "Delegate Training Program",
      href: "/programs/training-cell"
    },
   
    {
      title: "Public Speaking",
      href: "/programs/training-cell"
      
    }
  ],
  partnerships: [
    {
      title: "Partnership Program",
      href: "/partnerships"
    },
    // {
    //   title: "Institution Services",
    //   href: "/programs/institution-services"
    // }
  ]
};



// Sub-pages of "About" (shared by the desktop menu overlay and the legacy dropdown)
export const ABOUT_LINKS = [
  { title: 'About SMJMUN', href: '/about' },
  { title: 'About The Founder', href: '/founder' },
  { title: 'About The Logo', href: '/about-logo' },
];

// Short blurbs shown in the right-hand pane of the desktop menu overlay
export const MENU_DESCRIPTIONS: Record<string, string> = {
  Home: 'Start at the beginning. Our latest conferences, programs and stories, all in one place.',
  About: 'Who we are, the vision behind SMJMUN, and the story our emblem tells.',
  Conferences: 'Model United Nations conferences that bring young delegates together to debate, negotiate and lead.',
  Programs: 'Associations, training and partnerships that build lasting skills in diplomacy and public speaking.',
  Courses: 'Learn at your own pace with guided video courses from experienced MUN mentors.',
  Chamber: 'SMJMUN Chamber, our live committee console: roll call, motions, voting and scoring for chairs, plus the organizer desk.',
  Gallery: 'Moments from our conferences, committees and the people who make them.',
  Blogs: 'Insights, guides and reflections from the SMJMUN community.',
};

// Bottom "Quick Links" strip of the desktop menu overlay
export const MENU_QUICK_LINKS = [
  { label: 'Contact Us', href: '/contact' },
  { label: 'Past Conferences', href: '/conferences#past-conferences' },
  { label: 'Partner With Us', href: '/partnerships' },
  { label: 'Courses', href: '/courses' },
  { label: 'SMJMUN Chamber', href: '/chamber' },
];
