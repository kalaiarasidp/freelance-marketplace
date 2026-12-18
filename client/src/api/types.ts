import type { components, paths } from './schema';

export type ApiPaths = paths;
export type User = components['schemas']['User'];
export type UserRole = User['role'];
export type AuthSuccess = components['schemas']['AuthSuccess'];
export type RegisterBody = components['schemas']['RegisterBody'];
export type LoginBody = components['schemas']['LoginBody'];
export type Project = components['schemas']['Project'];
export type CreateProjectBody = components['schemas']['CreateProjectBody'];
export type Proposal = components['schemas']['Proposal'];
export type Contract = components['schemas']['Contract'];
export type Milestone = components['schemas']['Milestone'];
export type Payment = components['schemas']['Payment'];
export type PaymentEvent = components['schemas']['PaymentEvent'];
export type ChatMessage = components['schemas']['Message'];
export type AppNotification = components['schemas']['Notification'];
export type Review = components['schemas']['Review'];
export type ReputationSummary = components['schemas']['ReputationSummary'];
export type Dispute = components['schemas']['Dispute'];
export type AuditLog = components['schemas']['AuditLog'];
export type PublicProfile = components['schemas']['PublicProfile'];
export type FreelancerProfileBody = components['schemas']['FreelancerProfileBody'];
export type ErrorResponse = components['schemas']['ErrorResponse'];

export type ProjectCategory = Project['category'];
export type ProjectSkill = Project['requiredSkills'][number];
