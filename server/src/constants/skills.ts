// Pure catalog shared by the API, demo data and browser. Slugs are stored on existing records.
export const SKILL_GROUPS = {
  'writing-translation': {
    label: 'Writing & translation',
    skills: ['copywriting', 'content-writing', 'editing', 'proofreading', 'translation', 'transcription'],
  },
  'graphic-design': {
    label: 'Art & graphic design',
    skills: ['illustration', 'logo-design', 'branding', 'packaging-design', 'typography', 'photoshop'],
  },
  'marketing': {
    label: 'Marketing & social media',
    skills: ['social-media', 'seo', 'email-marketing', 'market-research', 'copywriting', 'paid-ads'],
  },
  'video-audio': {
    label: 'Video & audio',
    skills: ['video-editing', 'sound-design', 'voice-over', 'animation', 'podcast-editing', 'subtitling'],
  },
  'photography': {
    label: 'Photography',
    skills: ['product-photography', 'event-photography', 'photo-editing', 'lightroom', 'photoshop'],
  },
  'business-support': {
    label: 'Business & admin support',
    skills: ['bookkeeping', 'excel', 'virtual-assistance', 'customer-support', 'data-entry', 'project-management'],
  },
  'education': {
    label: 'Teaching & learning',
    skills: ['tutoring', 'lesson-planning', 'curriculum-design', 'instructional-design', 'course-writing'],
  },
  'web-development': {
    label: 'Web development',
    skills: ['typescript', 'javascript', 'react', 'nextjs', 'tailwind-css', 'nodejs'],
  },
  'mobile-development': {
    label: 'Mobile development',
    skills: ['react-native', 'flutter', 'typescript', 'ui-ux'],
  },
  'backend-api': {
    label: 'Backend & APIs',
    skills: ['nodejs', 'express', 'mongodb', 'postgresql', 'python', 'django', 'fastapi', 'graphql', 'rest-api', 'go', 'rust', 'typescript'],
  },
  'ui-ux-design': {
    label: 'UI & UX design',
    skills: ['figma', 'ui-ux', 'prototyping', 'user-research'],
  },
  'devops-cloud': {
    label: 'DevOps & cloud',
    skills: ['docker', 'kubernetes', 'aws', 'go'],
  },
  'data-ml': {
    label: 'Data & machine learning',
    skills: ['python', 'postgresql', 'excel', 'data-analysis', 'machine-learning'],
  },
  'qa-testing': {
    label: 'Software testing',
    skills: ['playwright', 'vitest', 'typescript', 'manual-testing'],
  },
} as const;

export type AllowedCategory = keyof typeof SKILL_GROUPS;
export type AllowedSkill = (typeof SKILL_GROUPS)[AllowedCategory]['skills'][number];

// Zod needs a non-empty tuple for enum validation.
export const ALLOWED_CATEGORIES = Object.keys(SKILL_GROUPS) as [AllowedCategory, ...AllowedCategory[]];
export const ALLOWED_SKILLS = [...new Set(Object.values(SKILL_GROUPS).flatMap(group => group.skills))] as
  [AllowedSkill, ...AllowedSkill[]];
