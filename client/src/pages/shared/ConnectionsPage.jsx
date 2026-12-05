import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import {
  Users, UserCheck, Clock, MessageSquare, Check, X, Building2,
  GraduationCap, Mail, Code, ArrowRight,
} from 'lucide-react';
import { connectionsApi, getErrorMessage } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useSocket } from '../../context/SocketContext';
import Avatar from '../../components/Avatar';
import { EmptyState, LoadingSpinner, StatusBadge } from '../../components/ui';
import { formatDate, formatRelativeTime } from '../../utils/helpers';

export default function ConnectionsPage() {
  const { user } = useAuth();
  const { socket, isUserOnline, refreshUnreadCount } = useSocket();
  const navigate = useNavigate();

  const isStudent = user?.role === 'student';
  const isAlumni = user?.role === 'alumni';

  const [activeTab, setActiveTab] = useState(isAlumni ? 'requests' : 'connections');
  const [statusFilter, setStatusFilter] = useState(isAlumni ? 'pending' : '');
  const [connections, setConnections] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [accRes, reqRes] = await Promise.all([
        connectionsApi.getAccepted(),
        isStudent
          ? connectionsApi.getSent(statusFilter ? { status: statusFilter } : undefined)
          : connectionsApi.getReceived(statusFilter ? { status: statusFilter } : undefined),
      ]);
      setConnections(accRes.data.connections || []);
      setRequests(reqRes.data.requests || []);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isStudent, statusFilter]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    if (!socket) return;
    const onAccepted = () => {
      fetchAll();
      refreshUnreadCount();
    };
    socket.on('connection_accepted', onAccepted);
    return () => socket.off('connection_accepted', onAccepted);
  }, [socket, fetchAll, refreshUnreadCount]);

  const handleAccept = async (id) => {
    setActingId(id);
    try {
      await connectionsApi.accept(id);
      toast.success('Connection request accepted! A private conversation has been created.');
      fetchAll();
      refreshUnreadCount();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async (id) => {
    setActingId(id);
    try {
      await connectionsApi.reject(id);
      toast.success('Connection request declined.');
      fetchAll();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setActingId(null);
    }
  };

  const openChat = (conversationId) => {
    const base = isStudent ? '/dashboard/student' : '/dashboard/alumni';
    navigate(`${base}/messages?conversation=${conversationId}`);
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-title">
            {isStudent ? 'My Connections' : 'Connections & Requests'}
          </h1>
          <p className="page-subtitle">
            {isStudent
              ? 'Manage your alumni connections and track sent requests.'
              : 'Review student connection requests and chat with connected students.'}
          </p>
        </div>
        {isStudent && (
          <Link to="/dashboard/student/discover-alumni" className="btn-primary self-start sm:self-auto">
            Browse Alumni <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-700 pb-2">
        {isStudent ? (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('connections')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                activeTab === 'connections'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <UserCheck className="h-4 w-4" /> My Connections ({connections.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('requests')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                activeTab === 'requests'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Clock className="h-4 w-4" /> My Requests ({requests.length})
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('requests')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                activeTab === 'requests'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Clock className="h-4 w-4" /> Connection Requests
              {pendingCount > 0 && (
                <span className="px-1.5 py-0.5 text-xs rounded-full bg-amber-500 text-white font-bold">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('connections')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                activeTab === 'connections'
                  ? 'bg-brand-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="h-4 w-4" /> Connected Students ({connections.length})
            </button>
          </>
        )}
      </div>

      {/* Status filter on Requests tab */}
      {activeTab === 'requests' && (
        <div className="flex gap-2 flex-wrap">
          {['', 'pending', 'accepted', 'rejected'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                statusFilter === s
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
              }`}
            >
              {s === '' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12"><LoadingSpinner size="lg" /></div>
      ) : activeTab === 'connections' ? (
        connections.length === 0 ? (
          <EmptyState
            icon={Users}
            title={isStudent ? 'No connections yet' : 'No connected students yet'}
            description={
              isStudent
                ? 'Browse alumni profiles and send a connection request to start networking.'
                : 'Accepted student connection requests will appear here.'
            }
            action={
              isStudent ? (
                <Link to="/dashboard/student/discover-alumni" className="btn-primary">
                  Browse Alumni
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {connections.map((conn) => {
              const peer = conn.peer;
              const online = isUserOnline(peer?._id);
              return (
                <motion.div
                  key={conn._id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="card p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start gap-3">
                      <div className="relative flex-shrink-0">
                        <Avatar user={peer} size="lg" />
                        <span
                          className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white dark:border-slate-800 ${
                            online ? 'bg-green-500' : 'bg-slate-400'
                          }`}
                          title={online ? 'Online' : 'Offline'}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                          {peer?.name}
                        </h3>
                        {isStudent ? (
                          <>
                            {peer?.currentRole && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {peer.currentRole}
                              </p>
                            )}
                            {peer?.currentCompany && (
                              <p className="text-xs text-brand-600 dark:text-brand-400 truncate">
                                {peer.currentCompany}
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            {peer?.email && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {peer.email}
                              </p>
                            )}
                            <p className="text-xs text-slate-400 mt-0.5">
                              {peer?.department} · Class of {peer?.graduationYear}
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    {conn.peerSkills?.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-3">
                        {conn.peerSkills.slice(0, 4).map((sk) => (
                          <span key={sk} className="badge-blue">{sk}</span>
                        ))}
                      </div>
                    )}

                    {conn.lastMessagePreview && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-3 truncate">
                        {conn.lastMessagePreview} · {formatRelativeTime(conn.lastMessageAt)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-700">
                    <span className="text-xs text-slate-400">
                      Connected {formatDate(conn.connectedAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openChat(conn.conversationId)}
                      className="btn-primary text-xs py-1.5 px-3 relative"
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> Chat
                      {conn.unreadCount > 0 && (
                        <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded-full bg-white text-brand-700 font-bold">
                          {conn.unreadCount}
                        </span>
                      )}
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )
      ) : requests.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="No connection requests"
          description={
            isStudent
              ? 'You have not sent any connection requests matching this filter.'
              : 'Incoming connection requests from students will appear here.'
          }
        />
      ) : (
        <div className="space-y-3">
          {requests.map((req) => {
            const person = isStudent ? req.alumni : req.student;
            const skills = isStudent
              ? person?.skills || []
              : req.studentProfile?.skills || [];
            return (
              <motion.div
                key={req._id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="card p-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <Avatar user={person} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          {person?.name}
                        </p>
                        <StatusBadge status={req.status} />
                      </div>

                      {isStudent ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 flex-wrap">
                          {person?.currentRole && <span>{person.currentRole}</span>}
                          {person?.currentCompany && (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3 w-3" /> {person.currentCompany}
                            </span>
                          )}
                          {person?.department && <span>· {person.department}</span>}
                        </p>
                      ) : (
                        <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5 mt-1">
                          {person?.email && (
                            <p className="flex items-center gap-1.5">
                              <Mail className="h-3 w-3" /> {person.email}
                            </p>
                          )}
                          <p className="flex items-center gap-1.5">
                            <GraduationCap className="h-3 w-3" />
                            {person?.department || '—'} · Graduation Year {person?.graduationYear || '—'}
                          </p>
                        </div>
                      )}

                      {skills.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap mt-2">
                          <Code className="h-3 w-3 text-slate-400" />
                          {skills.slice(0, 6).map((sk) => (
                            <span key={sk} className="badge-blue">{sk}</span>
                          ))}
                        </div>
                      )}

                      <p className="text-xs text-slate-400 mt-2">
                        Requested on {formatDate(req.createdAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {req.status === 'pending' && isAlumni && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleAccept(req._id)}
                          disabled={actingId === req._id}
                          className="btn-primary text-xs px-3 py-1.5"
                        >
                          {actingId === req._id ? <LoadingSpinner size="sm" /> : <><Check className="h-3.5 w-3.5" /> Accept</>}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReject(req._id)}
                          disabled={actingId === req._id}
                          className="btn-danger text-xs px-3 py-1.5"
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </button>
                      </>
                    )}

                    {req.status === 'accepted' && req.conversationId && (
                      <button
                        type="button"
                        onClick={() => openChat(req.conversationId)}
                        className="btn-primary text-xs px-3 py-1.5"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> Chat
                      </button>
                    )}

                    {req.status === 'rejected' && isStudent && (
                      <span className="text-xs text-red-500 dark:text-red-400">
                        Request declined (cannot resend)
                      </span>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
