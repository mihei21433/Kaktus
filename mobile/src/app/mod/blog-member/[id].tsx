/** Команда: публикации участника за период (рилсы, посты, сторис), подписчики и поддержка от коллег. */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BlogCounts, FollowersCard, MediaCard } from '@/components/blog-ui';
import { LoadState } from '@/components/mod-ui';
import { type BlogPeriod, type MemberBlog, PERIODS } from '@/data/blog';
import { useQuery } from '@/data/mod';
import { Header, Screen, Segmented, Small } from '@/ui';

export default function MemberBlogScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [period, setPeriod] = useState<BlogPeriod>('week');
  const { data, error, loading, reload } = useQuery<MemberBlog>(`/v1/mod/members/${id}/blog?period=${period}`);

  return (
    <Screen header={<Header title={name ?? 'Блог участника'} onBack={() => router.back()} />}>
      <Segmented<BlogPeriod> value={period} onChange={setPeriod} options={PERIODS} />
      {!data ? <LoadState loading={loading} error={error} onRetry={reload} /> : null}
      {data ? (
        <>
          {data.instagram ? <Small style={{ fontSize: 12 }}>@{data.instagram}</Small> : null}
          <BlogCounts counts={data.counts} size={24} />
          {data.followers ? <FollowersCard followers={data.followers} period={period} /> : null}
          {!data.media.length ? <Small>За этот период публикаций нет.</Small> : null}
          {data.media.map((m) => (
            <MediaCard
              key={m.id}
              m={m}
              pendingLabel="Не поддержали"
              onPress={() => router.push({ pathname: '/blog-post/[id]', params: { id: m.id, member: id } })}
            />
          ))}
        </>
      ) : null}
    </Screen>
  );
}
