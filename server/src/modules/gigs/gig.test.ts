import { randomUUID } from 'crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../app';
import { Contract } from '../contracts/contract.model';
import { Notification } from '../jobs/jobEffects.model';
import { Milestone } from '../milestones/milestone.model';
import { Project } from '../projects/project.model';
import { Gig } from './gig.model';

let db: MongoMemoryReplSet;
const api = supertest(createApp());
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await Promise.all([Contract.init(), Gig.init(), Notification.init(), Milestone.init(), Project.init()]);
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await db.stop();
});

it('orders a published service once, preserves terms and respects pauses and roles', async () => {
  async function register(role: string) {
    const response = await api.post('/api/auth/register').send({
      role, name: role, email: role + '@example.com', password: 'Password123',
    }).expect(201);
    return 'Bearer ' + response.body.data.accessToken;
  }
  const seller = await register('freelancer');
  const buyer = await register('client');
  const listing = {
    title: 'Build a dashboard', description: 'Responsive charts for your analytics',
    category: 'web-development', pricePaise: 20000, deliveryDays: 4,
  };
  await api.post('/api/gigs').set('Authorization', buyer).send(listing).expect(403);
  const gig = (await api.post('/api/gigs').set('Authorization', seller).send(listing).expect(201)).body.data;
  const terms = {
    gigId: gig._id, revision: gig.revision, expectedPaise: gig.pricePaise,
    brief: 'Private client requirements', requestId: randomUUID(),
  };
  const order = () => api.post('/api/orders').set('Authorization', buyer);
  await order().send({ ...terms, expectedPaise: 100 }).expect(409);
  const [first, second] = await Promise.all([order().send(terms).expect(200), order().send(terms).expect(200)]);
  expect(first.body.data._id).toBe(second.body.data._id);
  expect(await Contract.countDocuments()).toBe(1);
  expect(await Notification.countDocuments()).toBe(1);
  expect((await Milestone.findOne())?.amountPaise).toBe(gig.pricePaise);
  expect((await Project.findOne())?.description).toBe(listing.description);
  await api.patch('/api/gigs/' + gig._id).set('Authorization', seller)
    .send({ revision: gig.revision, active: false, pricePaise: 40000 }).expect(200);
  await order().send({ ...terms, requestId: randomUUID() }).expect(409);
  await order().send(terms).expect(200);
  expect((await api.get('/api/gigs').set('Authorization', buyer)).body.data.gigs).toHaveLength(0);
  const orders = (await api.get('/api/orders').set('Authorization', seller)).body.data.contracts;
  expect(orders[0].agreedPaise).toBe(listing.pricePaise);
}, 20000);
