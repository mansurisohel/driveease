import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from './AuthContext';
import { contactService } from '../services/contacts';
import { getErrorMessage } from '../services/api';

const ContactContext = createContext();

export const ContactProvider = ({ children }) => {
  const { user } = useAuth();
  const isStaff = !!user && user.role !== 'user';
  const [contactMessages, setContactMessages] = useState([]);

  const load = useCallback(async () => {
    if (!isStaff) { setContactMessages([]); return; }
    try { setContactMessages((await contactService.list()).data.messages); } catch { /* ignore */ }
  }, [isStaff]);
  useEffect(() => { load(); }, [load, user?.id]);
  useEffect(() => {
    if (!isStaff) return undefined;
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [isStaff, load]);

  /** Public contact form — throws on failure so the form can show the error and keep the text. */
  const addContactMessage = async (form) => {
    try { return (await contactService.submit({ name: form.name.trim(), email: form.email.trim(), subject: form.subject, message: form.message.trim() })).message; }
    catch (e) { throw new Error(getErrorMessage(e)); }
  };

  const setStatus = async (id, status) => {
    const prev = contactMessages;
    setContactMessages((p) => p.map((m) => (m.id === id ? { ...m, status } : m)));
    try { await contactService.setStatus(id, status); } catch (e) { setContactMessages(prev); toast.error(getErrorMessage(e)); }
  };
  const markMessageRead = (id) => {
    const m = contactMessages.find((x) => x.id === id);
    if (m && m.status === 'unread') setStatus(id, 'read');
  };
  const markMessageReplied = (id) => setStatus(id, 'replied');
  const deleteMessage = async (id) => {
    const prev = contactMessages;
    setContactMessages((p) => p.filter((m) => m.id !== id));
    try { await contactService.remove(id); } catch (e) { setContactMessages(prev); toast.error(getErrorMessage(e)); }
  };

  const unreadCount = contactMessages.filter((m) => m.status === 'unread').length;

  return (
    <ContactContext.Provider value={{ contactMessages, unreadCount, addContactMessage, markMessageRead, markMessageReplied, deleteMessage }}>
      {children}
    </ContactContext.Provider>
  );
};

export const useContact = () => {
  const ctx = useContext(ContactContext);
  if (!ctx) throw new Error('useContact must be used within ContactProvider');
  return ctx;
};
