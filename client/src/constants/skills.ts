export {
  ALLOWED_CATEGORIES as PROJECT_CATEGORIES,
  ALLOWED_SKILLS as PROJECT_SKILLS,
  SKILL_GROUPS,
} from '../../../server/src/constants/skills';

const labels: Record<string, string> = {
  javascript: 'JavaScript', typescript: 'TypeScript', nextjs: 'Next.js', nodejs: 'Node.js',
  mongodb: 'MongoDB', postgresql: 'PostgreSQL', fastapi: 'FastAPI', graphql: 'GraphQL',
  'rest-api': 'REST APIs', 'ui-ux': 'UI/UX', 'react-native': 'React Native',
  'tailwind-css': 'Tailwind CSS', aws: 'AWS', seo: 'SEO',
};

export function skillLabel(skill: string): string {
  return labels[skill] ?? skill.replace(/-/g, ' ').replace(/^./, first => first.toUpperCase());
}
