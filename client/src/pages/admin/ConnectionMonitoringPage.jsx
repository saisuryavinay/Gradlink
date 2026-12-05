import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import {
  Users, Clock, CheckCircle, XCircle, MessageSquare, Activity, ShieldCheck,
} from 'lucide-react';
import { adminApi, getErrorMessage } from '../../services/api';
import { StatCard, LoadingSpinner, StatusBadge, EmptyState } from '../../components/ui';
import { formatDate, formatRelativeTime } from '../../utils/helpers';

export default function AdminConnectionMonitoringPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    adminApi.getConnectionMonitoring()
      .then((res) => setData(res.data))
      .catch((err) => toast.error(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="flex justify-center py-20"><LoadingSpinner size="lg" /></div>;
  }

  const stats = data?.stats || {};
  const recentRequests = data?.recentRequests || [];
  const conversationActivity = data?.conversationActivity || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Connection &amp; Messaging Monitoring</h1>
        <p className="page-subtitle">
          Aggregate overview of student–alumni connections and messaging activity.
        </p>
      </div>

      {/* Privacy Notice */}
      <div className="flex items-start gap-3 p-4 rounded-xl bg-brand-50 dark:bg-brand-900/20 border border-brand-200 dark:border-brand-800 text-sm text-brand-800 dark:text-brand-200">
        <ShieldCheck className="h-5 w-5 flex-shrink-0 mt-0.5 text-brand-600 dark:text-brand-400" />
        <div>
          <p className="font-semibold">Privacy Protected</p>
          <p className="text-xs text-brand-700 dark:text-brand-300 mt-0.5">
            Administrators can monitor connection statuses and aggregate conversation metrics only. Private chat messages and shared files remain strictly private between participants.
          </p>
        </div>
      </div>

      {/* Aggregate Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Requests" value={stats.totalRequests} icon={Users} color="blue" />
        <StatCard title="Pending Requests" value={stats.pendingRequests} icon={Clock} color="yellow" />
        <StatCard title="Accepted" value={stats.acceptedRequests} icon={CheckCircle} color="green" />
        <StatCard title="Rejected" value={stats.rejectedRequests} icon={XCircle} color="red" />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Conversations" value={stats.totalConversations} icon={MessageSquare} color="purple" />
        <StatCard
          title="Active Conversations"
          value={stats.activeConversations}
          icon={Activity}
          color="green"
          subtitle="First message sent"
        />
        <StatCard
          title="Messages (24h)"
          value={stats.messagesLast24h}
          icon={MessageSquare}
          color="blue"
          subtitle={`${stats.totalMessages || 0} total`}
        />
        <StatCard
          title="Messages (7d)"
          value={stats.messagesLast7d}
          icon={Activity}
          color="purple"
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Recent Connection Requests */}
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
            <h2 className="section-title">Recent Connection Requests</h2>
          </div>
          {recentRequests.length === 0 ? (
            <EmptyState icon={Users} title="No connection requests yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-700/50">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Student</th>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Alumni</th>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Status</th>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentRequests.map((r) => (
                    <tr key={r._id} className="border-t border-slate-100 dark:border-slate-700">
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{r.studentId?.name || '—'}</p>
                        <p className="text-xs text-slate-400">{r.studentId?.department}</p>
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-800 dark:text-slate-200">{r.alumniId?.name || '—'}</p>
                        <p className="text-xs text-slate-400">{r.alumniId?.currentCompany || r.alumniId?.department}</p>
                      </td>
                      <td className="py-2.5 px-4"><StatusBadge status={r.status} /></td>
                      <td className="py-2.5 px-4 text-xs text-slate-400">{formatDate(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Conversation Activity Timestamps */}
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
            <h2 className="section-title">Conversation Activity (Metadata Only)</h2>
          </div>
          {conversationActivity.length === 0 ? (
            <EmptyState icon={MessageSquare} title="No conversations yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-700/50">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Participants</th>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Messages</th>
                    <th className="text-left py-2.5 px-4 font-medium text-slate-500 dark:text-slate-400">Last Activity</th>
                  </tr>
                </thead>
                <tbody>
                  {conversationActivity.map((c) => (
                    <tr key={c._id} className="border-t border-slate-100 dark:border-slate-700">
                      <td className="py-2.5 px-4">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {c.student?.name || 'Student'} ↔ {c.alumni?.name || 'Alumni'}
                        </p>
                        <p className="text-xs text-slate-400">
                          Created {formatDate(c.createdAt)}
                        </p>
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="badge-blue">{c.messageCount}</span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                        {c.lastMessageAt ? formatRelativeTime(c.lastMessageAt) : 'Not started'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
