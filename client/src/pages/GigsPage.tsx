import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Plus, Search, Store } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import type { components } from '../api/schema';
import { PROJECT_CATEGORIES, SKILL_GROUPS } from '../constants/skills';
import { useAuth } from '../context/AuthContext';
import { formatPaiseToInr } from '../utils/money';
import { ErrorState } from '../components/ui/ErrorState';
import { CardSkeletonList } from '../components/ui/LoadingState';
import { EmptyState } from '../components/ui/EmptyState';

type Gig = components['schemas']['Gig'];
type Listing = components['schemas']['GigInput'];
type Sort = 'newest' | 'price' | 'delivery';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';
const secondary = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50';

function categoryOptions() {
  return PROJECT_CATEGORIES.map((category) => (
    <option value={category} key={category}>{SKILL_GROUPS[category].label}</option>
  ));
}

function GigEditor({ gig, close }: { gig?: Gig; close: (saved: boolean) => void }) {
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const listing: Listing = {
        title: String(form.get('title')),
        description: String(form.get('description')),
        category: form.get('category') as Listing['category'],
        deliveryDays: Number(form.get('days')),
        pricePaise: Math.round(Number(form.get('price')) * 100),
      };
      if (gig) {
        return unwrapApiResponse(await apiClient.PATCH('/gigs/{id}', {
          params: { path: { id: gig._id } }, body: { ...listing, revision: gig.revision },
        }));
      }
      return unwrapApiResponse(await apiClient.POST('/gigs', { body: listing }));
    },
    onSuccess: () => close(true),
  });
  return (
    <form className="space-y-4 rounded-xl border bg-white p-5 text-sm font-medium" onSubmit={(e) => {
      e.preventDefault();
      save.mutate(new FormData(e.currentTarget));
    }}>
      <h2 className="text-xl font-semibold">{gig ? 'Edit gig' : 'Create a gig'}</h2>
      <label className="block">Service title
        <input className={field} name="title" required minLength={5} maxLength={120}
          defaultValue={gig?.title} placeholder="Design a cover for your podcast" />
      </label>
      <label className="block">What will you deliver?
        <textarea className={field} name="description" required minLength={20} maxLength={1000}
          rows={3} defaultValue={gig?.description} />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label>Category<select className={field} name="category" required defaultValue={gig?.category ?? ''}><option value="">Choose a category</option>{categoryOptions()}</select></label>
        <label>Price (₹)<input className={field} type="number" name="price" required min={1} max={1000000} step="0.01"
          defaultValue={gig && gig.pricePaise / 100} /></label>
        <label>Delivery days<input className={field} type="number" name="days" required min={1} max={365}
          defaultValue={gig?.deliveryDays ?? 5} /></label>
      </div>
      {save.isError && <ErrorState title="Could not save gig" error={save.error} />}
      <div className="flex gap-3">
        <button className={primary} disabled={save.isPending}>{gig ? 'Save changes' : 'Publish gig'}</button>
        <button type="button" className={secondary} disabled={save.isPending} onClick={() => close(false)}>Cancel</button>
      </div>
    </form>
  );
}

function OrderForm({ gig, close }: { gig: Gig; close: () => void }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [requestId] = useState(() => crypto.randomUUID());
  const order = useMutation({
    mutationFn: async (brief: string) => unwrapApiResponse(await apiClient.POST('/orders', {
      body: { gigId: gig._id, revision: gig.revision, expectedPaise: gig.pricePaise, requestId, brief },
    })),
    onSuccess: ({ data }) => {
      void cache.invalidateQueries({ queryKey: ['my-contracts'] });
      void cache.invalidateQueries({ queryKey: ['gigs'] });
      void cache.invalidateQueries({ queryKey: ['my-projects'] });
      navigate('/contracts/' + data._id);
    },
  });
  return (
    <form className="space-y-3 rounded-xl border border-indigo-200 bg-white p-5" onSubmit={(e) => {
      e.preventDefault();
      order.mutate(String(new FormData(e.currentTarget).get('brief')));
    }}>
      <h2 className="text-xl font-semibold">{gig.title}</h2>
      <p className="text-sm text-slate-600">{gig.seller} · Delivery in {gig.deliveryDays} days · Pay after approval</p>
      <p className="whitespace-pre-wrap break-words text-sm">{gig.description}</p>
      <label className="block text-sm font-medium">Your requirements
        <textarea name="brief" required minLength={5} maxLength={900} rows={3} className={field} />
      </label>
      {order.isError && <ErrorState title="Could not place order" error={order.error} />}
      <div className="flex gap-3">
        <button className={primary} disabled={order.isPending}>Place order · {formatPaiseToInr(gig.pricePaise)}</button>
        <button type="button" className={secondary} disabled={order.isPending} onClick={close}>Cancel</button>
      </div>
    </form>
  );
}

export function GigsPage(): React.ReactElement {
  const { user } = useAuth();
  const cache = useQueryClient();
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Gig['category'] | ''>('');
  const [sort, setSort] = useState<Sort>('newest');
  const [editing, setEditing] = useState<Gig | 'new' | null>(null);
  const [ordering, setOrdering] = useState<Gig | null>(null);
  const freelancer = user?.role === 'freelancer';
  const listings = useQuery({
    queryKey: ['gigs', user?._id, mine, search, category, sort, page],
    queryFn: async ({ signal }) => unwrapApiResponse(await apiClient.GET('/gigs', {
      signal,
      params: { query: {
        mine: mine ? 'true' : undefined, q: search.trim() || undefined,
        category: category || undefined, sort, page,
      } },
    })).data,
  });
  function resetFilters(own: boolean) {
    setPage(1);
    setSearch('');
    setCategory('');
    setSort('newest');
    setMine(own);
  }
  const toggle = useMutation({
    mutationFn: async (gig: Gig) => unwrapApiResponse(await apiClient.PATCH('/gigs/{id}', {
      params: { path: { id: gig._id } },
      body: { active: !gig.active, revision: gig.revision },
    })),
    onSettled: () => cache.invalidateQueries({ queryKey: ['gigs'] }),
  });

  if (editing) return <GigEditor gig={editing === 'new' ? undefined : editing} close={(saved) => {
    setEditing(null);
    if (saved) resetFilters(true);
    void cache.invalidateQueries({ queryKey: ['gigs'] });
  }} />;
  if (ordering) return <OrderForm gig={ordering} close={() => {
    setOrdering(null);
    void listings.refetch();
  }} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{mine ? 'My gigs' : 'Find a service'}</h1>
        <div className="flex flex-wrap gap-2">
          {user?.role !== 'admin' && <Link className={secondary} to="/orders">My orders</Link>}
          {freelancer && <>
            <button className={secondary} onClick={() => resetFilters(!mine)}>{mine ? 'Browse all' : 'My gigs'}</button>
            <button className={primary} onClick={() => setEditing('new')}><Plus size={16} />New gig</button>
          </>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <label className="relative">
          <Search className="absolute left-3 top-2.5 text-slate-400" size={18} />
          <input type="search" aria-label="Search gigs" placeholder="Search services or sellers" maxLength={100}
            className={field + ' pl-10'} value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </label>
        <select className={field} aria-label="Filter by category" value={category}
          onChange={(e) => { setCategory(e.target.value as typeof category); setPage(1); }}>
          <option value="">All categories</option>{categoryOptions()}
        </select>
        <select className={field} aria-label="Sort gigs" value={sort}
          onChange={(e) => { setSort(e.target.value as Sort); setPage(1); }}>
          <option value="newest">Newest first</option>
          <option value="price">Lowest price</option>
          <option value="delivery">Fastest delivery</option>
        </select>
      </div>
      {toggle.isError && <ErrorState title="Could not update gig" error={toggle.error} />}
      {listings.isLoading && <CardSkeletonList count={3} />}
      {listings.isError && <ErrorState title="Could not load gigs" error={listings.error} onRetry={() => void listings.refetch()} />}
      {listings.data?.gigs.length === 0 && <EmptyState icon={<Store />} title="No gigs found"
        description={mine ? 'Publish a service or change your filters.' : 'Try another search or browse open projects.'}
        action={<Link to="/projects" className={secondary}>Browse projects</Link>} />}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {listings.data?.gigs.map((gig) => (
          <article key={gig._id} className="flex min-w-0 flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex justify-between gap-2 text-xs font-medium text-indigo-700">
              <span>{SKILL_GROUPS[gig.category].label}</span>
              {!gig.active && <span className="text-amber-700">Paused</span>}
            </div>
            <div className="break-words">
              <h2 className="text-lg font-semibold">{gig.title}</h2>
              <p className="text-sm text-slate-500">{gig.seller} · {gig.orderCount} orders</p>
            </div>
            <p className="flex-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">{gig.description}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <span className="flex items-center gap-1.5 text-sm text-slate-600"><Clock size={15} />{gig.deliveryDays} days</span>
              <strong className="text-lg">{formatPaiseToInr(gig.pricePaise)}</strong>
            </div>
            {user?.role === 'client' && <button className={primary} onClick={() => setOrdering(gig)}>Review order</button>}
            {gig.freelancerId === user?._id && <div className="flex gap-2">
              <button className={secondary} onClick={() => setEditing(gig)}>Edit gig</button>
              <button className={secondary} disabled={toggle.isPending} onClick={() => toggle.mutate(gig)}>
                {gig.active ? 'Pause' : 'Resume'}
              </button>
            </div>}
          </article>
        ))}
      </div>
      {(page > 1 || listings.data?.hasNext) && <div className="flex items-center justify-center gap-4">
        <button className={secondary} disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button className={secondary} disabled={!listings.data?.hasNext} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </div>
  );
}
