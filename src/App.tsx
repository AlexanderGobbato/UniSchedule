import { useEffect, useState } from 'react';
import { 
  GoogleAuthProvider, 
  signInWithPopup, 
  signOut, 
  onAuthStateChanged, 
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  collection, 
  doc, 
  getDoc, 
  setDoc, 
  onSnapshot, 
  query, 
  addDoc, 
  updateDoc, 
  deleteDoc,
  orderBy,
  getDocFromServer
} from 'firebase/firestore';
import { format } from 'date-fns';
import { 
  Calendar, 
  Clock, 
  Plus, 
  Trash2, 
  LogOut, 
  Users, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  Loader2,
  ChevronRight,
  UserPlus
} from 'lucide-react';
import { auth, db } from './firebase';
import { UserProfile, Slot, OperationType, FirestoreErrorInfo } from './types';
import { cn } from './lib/utils';

// Error Handler
function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [whitelist, setWhitelist] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isWhitelisted, setIsWhitelisted] = useState<boolean | null>(null);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const isMaster = firebaseUser.email === "alexandergobbato@gmail.com";
          
          // Check whitelist
          const whitelistRef = doc(db, 'whitelist', firebaseUser.email || '');
          const whitelistSnap = await getDoc(whitelistRef);
          
          if (!isMaster && !whitelistSnap.exists()) {
            setIsWhitelisted(false);
            setLoading(false);
            return;
          }
          
          setIsWhitelisted(true);
          const docRef = doc(db, 'users', firebaseUser.uid);
          const docSnap = await getDoc(docRef);
          
          if (docSnap.exists()) {
            setProfile(docSnap.data() as UserProfile);
          } else {
            const newProfile: UserProfile = {
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              name: firebaseUser.displayName || '',
              role: isMaster ? 'master' : 'student'
            };
            await setDoc(docRef, newProfile);
            setProfile(newProfile);
          }
        } catch (err) {
          console.error("Error fetching profile:", err);
          setError("Erro ao carregar perfil.");
        }
      } else {
        setProfile(null);
        setIsWhitelisted(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  // Test Connection
  useEffect(() => {
    async function testConnection() {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if(error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration. ");
          setError("Erro de conexão com o Firebase.");
        }
      }
    }
    testConnection();
  }, []);

  // Slots Listener
  useEffect(() => {
    if (!user || !isWhitelisted) return;
    const q = query(collection(db, 'slots'), orderBy('date'), orderBy('time'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const newSlots = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Slot));
      setSlots(newSlots);
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'slots'));
    return unsubscribe;
  }, [user, isWhitelisted]);

  // Users & Whitelist Listener (Master only)
  useEffect(() => {
    if (!profile || profile.role !== 'master') return;
    
    const usersUnsubscribe = onSnapshot(query(collection(db, 'users')), (snapshot) => {
      setUsers(snapshot.docs.map(doc => doc.data() as UserProfile));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'users'));

    const whitelistUnsubscribe = onSnapshot(collection(db, 'whitelist'), (snapshot) => {
      setWhitelist(snapshot.docs.map(doc => doc.id));
    }, (err) => handleFirestoreError(err, OperationType.LIST, 'whitelist'));

    return () => {
      usersUnsubscribe();
      whitelistUnsubscribe();
    };
  }, [profile]);

  const login = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (err) {
      console.error("Login error:", err);
      setError("Erro ao fazer login.");
    }
  };

  const logout = () => signOut(auth);

  const addSlot = async (date: string, time: string) => {
    try {
      await addDoc(collection(db, 'slots'), {
        date,
        time,
        status: 'available'
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'slots');
    }
  };

  const deleteSlot = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'slots', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'slots');
    }
  };

  const toggleSlotStatus = async (slot: Slot) => {
    if (profile?.role !== 'master') return;
    const newStatus = slot.status === 'inactive' ? 'available' : 'inactive';
    try {
      await updateDoc(doc(db, 'slots', slot.id), { status: newStatus });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'slots');
    }
  };

  const bookSlot = async (slot: Slot) => {
    if (!profile || slot.status !== 'available') return;
    try {
      await updateDoc(doc(db, 'slots', slot.id), {
        status: 'booked',
        bookedBy: profile.uid,
        bookedByName: profile.name || profile.email
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'slots');
    }
  };

  const addToWhitelist = async (email: string) => {
    if (!email) return;
    try {
      await setDoc(doc(db, 'whitelist', email.toLowerCase()), { email: email.toLowerCase() });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'whitelist');
    }
  };

  const removeFromWhitelist = async (email: string) => {
    try {
      await deleteDoc(doc(db, 'whitelist', email));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'whitelist');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center">
          <Calendar className="w-16 h-16 text-blue-600 mx-auto mb-6" />
          <h1 className="text-3xl font-bold text-gray-900 mb-2">UniSchedule</h1>
          <p className="text-gray-600 mb-8">Agendamento de reuniões para grupos universitários</p>
          <button
            onClick={login}
            className="w-full flex items-center justify-center gap-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-6 rounded-xl transition-all shadow-lg hover:shadow-xl"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-6 h-6 bg-white rounded-full p-1" alt="Google" />
            Entrar com Google
          </button>
          {error && <p className="mt-4 text-red-500 text-sm">{error}</p>}
        </div>
      </div>
    );
  }

  if (isWhitelisted === false) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center">
          <XCircle className="w-16 h-16 text-red-500 mx-auto mb-6" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Acesso Negado</h1>
          <p className="text-gray-600 mb-8">Seu e-mail ({user.email}) não está na lista de usuários permitidos. Entre em contato com o administrador.</p>
          <button
            onClick={logout}
            className="w-full bg-gray-200 hover:bg-gray-300 text-gray-800 font-semibold py-3 px-6 rounded-xl transition-all"
          >
            Sair
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-6 h-6 text-blue-600" />
            <span className="text-xl font-bold text-gray-900">UniSchedule</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:block text-right">
              <p className="text-sm font-medium text-gray-900">{profile?.name || user.displayName}</p>
              <p className="text-xs text-gray-500 capitalize">{profile?.role === 'master' ? 'Administrador' : 'Estudante'}</p>
            </div>
            <button
              onClick={logout}
              className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
              title="Sair"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {profile?.role === 'master' ? (
          <MasterDashboard 
            slots={slots} 
            users={users} 
            whitelist={whitelist}
            onAddSlot={addSlot} 
            onDeleteSlot={deleteSlot} 
            onToggleStatus={toggleSlotStatus} 
            onAddToWhitelist={addToWhitelist}
            onRemoveFromWhitelist={removeFromWhitelist}
          />
        ) : (
          <StudentDashboard 
            slots={slots} 
            onBook={bookSlot} 
            currentUserId={user.uid}
          />
        )}
      </main>

      {error && (
        <div className="fixed bottom-4 right-4 bg-red-50 border-l-4 border-red-500 p-4 shadow-lg rounded-r-lg flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4">
          <AlertCircle className="w-5 h-5 text-red-500" />
          <p className="text-sm text-red-700">{error}</p>
          <button onClick={() => setError(null)} className="text-red-400 hover:text-red-600">
            <CheckCircle2 className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

function MasterDashboard({ 
  slots, 
  users, 
  whitelist,
  onAddSlot, 
  onDeleteSlot, 
  onToggleStatus,
  onAddToWhitelist,
  onRemoveFromWhitelist
}: { 
  slots: Slot[], 
  users: UserProfile[], 
  whitelist: string[],
  onAddSlot: (d: string, t: string) => void,
  onDeleteSlot: (id: string) => void,
  onToggleStatus: (s: Slot) => void,
  onAddToWhitelist: (e: string) => void,
  onRemoveFromWhitelist: (e: string) => void
}) {
  const [newDate, setNewDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [newTime, setNewTime] = useState('09:00');
  const [newEmail, setNewEmail] = useState('');

  return (
    <div className="space-y-8">
      {/* Quick Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
              <Calendar className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Total de Horários</p>
              <p className="text-2xl font-bold text-gray-900">{slots.length}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-green-50 text-green-600 rounded-xl">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Agendados</p>
              <p className="text-2xl font-bold text-gray-900">{slots.filter(s => s.status === 'booked').length}</p>
            </div>
          </div>
        </div>
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm text-gray-500">Usuários Permitidos</p>
              <p className="text-2xl font-bold text-gray-900">{whitelist.length}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Column: Forms */}
        <div className="lg:col-span-1 space-y-6">
          {/* Add Slot Form */}
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <Plus className="w-5 h-5 text-blue-600" />
              Novo Horário
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Data</label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Hora</label>
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              <button
                onClick={() => onAddSlot(newDate, newTime)}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2 px-4 rounded-lg transition-colors"
              >
                Adicionar Disponibilidade
              </button>
            </div>
          </div>

          {/* Add User (Whitelist) Form */}
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-purple-600" />
              Permitir Usuário
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">E-mail</label>
                <input
                  type="email"
                  placeholder="exemplo@universidade.edu"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-purple-500"
                />
              </div>
              <button
                onClick={() => { onAddToWhitelist(newEmail); setNewEmail(''); }}
                className="w-full bg-purple-600 hover:bg-purple-700 text-white font-semibold py-2 px-4 rounded-lg transition-colors"
              >
                Adicionar à Lista
              </button>
            </div>
          </div>

          {/* Whitelist List */}
          <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100">
            <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-600" />
              Lista de Permissões
            </h2>
            <div className="space-y-3 max-h-64 overflow-y-auto">
              {whitelist.map((email) => (
                <div key={email} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                  <p className="text-sm text-gray-900 truncate">{email}</p>
                  <button
                    onClick={() => onRemoveFromWhitelist(email)}
                    className="p-1 text-red-400 hover:text-red-600 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Slots List */}
        <div className="lg:col-span-2">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-6 border-b border-gray-100">
              <h2 className="text-lg font-bold text-gray-900">Agenda de Disponibilidade</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-gray-50 text-gray-500 text-xs uppercase font-semibold">
                  <tr>
                    <th className="px-6 py-4">Data</th>
                    <th className="px-6 py-4">Hora</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4">Reserva</th>
                    <th className="px-6 py-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {slots.map((slot) => (
                    <tr key={slot.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 text-sm text-gray-900">{format(new Date(slot.date + 'T00:00:00'), 'dd/MM/yyyy')}</td>
                      <td className="px-6 py-4 text-sm text-gray-900">{slot.time}</td>
                      <td className="px-6 py-4">
                        <span className={cn(
                          "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium",
                          slot.status === 'available' ? "bg-green-100 text-green-800" :
                          slot.status === 'booked' ? "bg-blue-100 text-blue-800" :
                          "bg-gray-100 text-gray-800"
                        )}>
                          {slot.status === 'available' ? <CheckCircle2 className="w-3 h-3" /> :
                           slot.status === 'booked' ? <Users className="w-3 h-3" /> :
                           <XCircle className="w-3 h-3" />}
                          {slot.status === 'available' ? 'Disponível' :
                           slot.status === 'booked' ? 'Agendado' : 'Inativo'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-500">
                        {slot.bookedByName || '-'}
                      </td>
                      <td className="px-6 py-4 text-right space-x-2">
                        <button
                          onClick={() => onToggleStatus(slot)}
                          className={cn(
                            "p-2 rounded-lg transition-colors",
                            slot.status === 'inactive' ? "text-green-600 hover:bg-green-50" : "text-gray-400 hover:bg-gray-100"
                          )}
                          title={slot.status === 'inactive' ? "Ativar" : "Desativar"}
                        >
                          {slot.status === 'inactive' ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => onDeleteSlot(slot.id)}
                          className="p-2 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {slots.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-12 text-center text-gray-500">
                        Nenhum horário cadastrado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StudentDashboard({ 
  slots, 
  onBook,
  currentUserId
}: { 
  slots: Slot[], 
  onBook: (s: Slot) => void,
  currentUserId: string
}) {
  const availableSlots = slots.filter(s => s.status === 'available');
  const myBookings = slots.filter(s => s.bookedBy === currentUserId);

  return (
    <div className="space-y-8">
      {/* My Bookings */}
      {myBookings.length > 0 && (
        <section>
          <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-green-600" />
            Meus Agendamentos
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {myBookings.map(slot => (
              <div key={slot.id} className="bg-white p-6 rounded-2xl shadow-sm border-l-4 border-l-green-500 border-gray-100">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <p className="text-sm text-gray-500">Data e Hora</p>
                    <p className="text-lg font-bold text-gray-900">
                      {format(new Date(slot.date + 'T00:00:00'), 'dd/MM/yyyy')} às {slot.time}
                    </p>
                  </div>
                  <CheckCircle2 className="w-6 h-6 text-green-500" />
                </div>
                <p className="text-xs text-gray-500 italic">Agendamento confirmado</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Available Slots */}
      <section>
        <h2 className="text-xl font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Clock className="w-6 h-6 text-blue-600" />
          Horários Disponíveis
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {availableSlots.map(slot => (
            <div key={slot.id} className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow group">
              <div className="flex items-center gap-4 mb-6">
                <div className="p-3 bg-blue-50 text-blue-600 rounded-xl group-hover:bg-blue-600 group-hover:text-white transition-colors">
                  <Calendar className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-900">{format(new Date(slot.date + 'T00:00:00'), 'eeee, dd/MM')}</p>
                  <p className="text-2xl font-bold text-gray-900">{slot.time}</p>
                </div>
              </div>
              <button
                onClick={() => onBook(slot)}
                className="w-full flex items-center justify-center gap-2 bg-gray-50 hover:bg-blue-600 text-gray-700 hover:text-white font-semibold py-3 px-4 rounded-xl transition-all"
              >
                Agendar Reunião
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ))}
          {availableSlots.length === 0 && (
            <div className="col-span-full bg-white p-12 rounded-2xl border border-dashed border-gray-300 text-center">
              <Clock className="w-12 h-12 text-gray-300 mx-auto mb-4" />
              <p className="text-gray-500">Nenhum horário disponível no momento.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
