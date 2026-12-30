"use client"

import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext.jsx";
import { usePermissions } from "../../Screens/PermissionsContext"; 
import { MdArrowBack } from 'react-icons/md';
import apiClient from '../../api/client';
import { Camera, Save, Trash2, Eye, EyeOff, Megaphone, Loader2, UserPlus, X, Check, ChevronDown, ChevronRight, MoreVertical, ShieldCheck, GraduationCap } from 'lucide-react';
import { getProfileImageSource } from '../../utils/imageHelpers';

// Split a "Class 11 - A" category label into { className, section }.
const splitClassLabel = (label) => {
  const str = String(label || '');
  const i = str.lastIndexOf(' - ');
  if (i === -1) return { className: str, section: '' };
  return { className: str.slice(0, i), section: str.slice(i + 3) };
};

// Pattern B: group class category labels by class name (keeping the full
// label as the selection key). Input order is preserved.
const groupClassLabels = (labels = []) => {
  const byName = new Map();
  (labels || []).forEach(label => {
    const { className, section } = splitClassLabel(label);
    if (!byName.has(className)) byName.set(className, []);
    byName.get(className).push({ label, section });
  });
  return [...byName.entries()].map(([className, rows]) => ({
    className, rows, hasSections: rows.some(r => r.section)
  }));
};

const GroupSettingsScreen = ({ group: propGroup, isEmbedded, onBack, onGroupDeleted }) => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  
  const { can, isAllAccess } = usePermissions();
  const canEdit = can('GroupChat', 'edit');
  const canDelete = can('GroupChat', 'delete');
  
  const initialGroup = propGroup || location.state?.group || {};
  
  const [group, setGroup] = useState(initialGroup);
  const [groupName, setGroupName] = useState(group.name || '');
  const [isReadOnly, setIsReadOnly] = useState(group.is_read_only === 1 || group.is_read_only === true);
  
  const [isSaving, setIsSaving] = useState(false);
  const [isViewerVisible, setViewerVisible] = useState(false);
  
  const [members, setMembers] = useState([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(true);

  // Add Member Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [options, setOptions] = useState({ classes: [], roles: [] });
  const [usersList, setUsersList] = useState([]); 
  
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [expandedSection, setExpandedSection] = useState(null); // Accordion state
  
  const [isAddingMembers, setIsAddingMembers] = useState(false);
  const [memberMenu, setMemberMenu] = useState(null); // { member, top, left } for the member-actions popup

  const hasEditRights = (user?.id === group.created_by) || canEdit || isAllAccess;
  const hasDeleteRights = (user?.id === group.created_by) || canDelete || isAllAccess;
  const iAmGroupAdmin = members.some(m => String(m.id) === String(user?.id) && (m.is_admin === 1 || m.is_admin === true));
  const canManageMembers = hasEditRights || iAmGroupAdmin;

  const fetchMembers = async () => {
    setIsLoadingMembers(true);
    try {
      const res = await apiClient.get(`/groups/${group.id}/members`);
      setMembers(res.data);
    } catch (error) {
      console.error("Failed to fetch members", error);
    } finally {
      setIsLoadingMembers(false);
    }
  };

  useEffect(() => {
    if (group.id) {
        fetchMembers();
    }
  }, [group.id]);
const [isLoadingOptions, setIsLoadingOptions] = useState(false);

useEffect(() => {
    if (!isAddModalOpen) return;
    
    const fetchOptions = async () => {
        setIsLoadingOptions(true);
        try {
            const [resOptions, resUsers] = await Promise.all([
                apiClient.get('/groups/options', { params: { userId: user.id, instId: user.institutionId } }),
                apiClient.get('/groups/users-options', { params: { instId: user.institutionId } })
            ]);
            console.log('OPTIONS:', resOptions.data);
            console.log('USERS:', resUsers.data);
            setOptions(resOptions.data);
            setUsersList(resUsers.data);
        } catch (error) {
            console.error("Failed to fetch group options", error);
        } finally {
            setIsLoadingOptions(false);
        }
    };
    fetchOptions();
}, [isAddModalOpen]); // ← simplified dependency array
  const handlePickImage = async (e) => {
    if (!hasEditRights) return;
    const file = e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert('Please select a valid image file.');
      e.target.value = ''; return;
    }

    const MAX_SIZE = 3 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
        alert('Image is too large! Please select a file under 3MB.');
        e.target.value = ''; return;
    }

    setIsSaving(true);
    const reader = new FileReader();
    reader.onloadend = async () => {
        try {
            const payload = { userId: user?.id, group_dp: reader.result };
            const res = await apiClient.put(`/groups/${group.id}/dp`, payload);
            setGroup({ ...group, group_dp_url: res.data.group_dp_url });
        } catch (error) {
            alert('Upload Failed: ' + (error.response?.data?.message || 'An error occurred.'));
        } finally {
            setIsSaving(false); e.target.value = ''; 
        }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveChanges = async () => {
    if (!groupName.trim()) return alert('Error: Group name cannot be empty.');
    setIsSaving(true);
    try {
      await apiClient.put(`/groups/${group.id}`, {
        userId: user.id, name: groupName.trim(), backgroundColor: group.background_color, isReadOnly: isReadOnly
      });
      const updatedGroup = { ...group, name: groupName.trim(), is_read_only: isReadOnly };
      alert('Success: Group details updated.');
      if (isEmbedded && onBack) onBack(); 
      else navigate('/WhatsAppLayout', { state: { selectedGroup: updatedGroup } });
    } catch (error) {
      alert('Save Failed: ' + (error.response?.data?.message || 'An error occurred.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteGroup = () => {
    if (window.confirm('Are you sure you want to permanently delete this group?')) performDeleteGroup();
  };

  const performDeleteGroup = async () => {
    try {
      await apiClient.delete(`/groups/${group.id}`, { data: { userId: user.id } });
      if (isEmbedded && onGroupDeleted) onGroupDeleted();
      else if (isEmbedded && onBack) onBack();
      else navigate('/WhatsAppLayout'); 
    } catch (error) {
      alert('Deletion Failed: ' + (error.response?.data?.message || 'An error occurred.'));
    }
  };

  const toggleCategory = (category) => {
    setSelectedCategories(prev => prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category]);
  };

  const toggleUser = (userId) => {
    setSelectedUserIds(prev => prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]);
  };

  const toggleSection = (section) => {
    setExpandedSection(prev => prev === section ? null : section);
  };

  const handleAddMembersSubmit = async () => {
    if (selectedCategories.length === 0 && selectedUserIds.length === 0) {
        return alert("Select at least one class, role, or specific individual");
    }
    setIsAddingMembers(true);
    try {
      await apiClient.post(`/groups/${group.id}/members`, {
        institutionId: user.institutionId,
        selectedCategories,
        selectedUserIds 
      });
      alert('Members added successfully!');
      setIsAddModalOpen(false);
      setSelectedCategories([]);
      setSelectedUserIds([]);
      setExpandedSection(null);
      fetchMembers(); 
    } catch (error) {
      alert('Error: ' + (error.response?.data?.message || 'Failed to add members'));
    } finally {
      setIsAddingMembers(false);
    }
  };

  const handleToggleAdmin = async (member) => {
    const makeAdmin = !(member.is_admin === 1 || member.is_admin === true);
    try {
      await apiClient.patch(`/groups/${group.id}/members/${member.id}/admin`, { makeAdmin });
      setMembers(prev => prev.map(m => m.id === member.id ? { ...m, is_admin: makeAdmin ? 1 : 0 } : m));
      setMemberMenu(null);
    } catch (error) {
      alert('Error: ' + (error.response?.data?.message || 'Failed to update admin.'));
    }
  };

  const handleRemoveMember = async (memberId, memberName) => {
    if (!window.confirm(`Are you sure you want to remove ${memberName} from this group?`)) return;
    try {
      await apiClient.delete(`/groups/${group.id}/members/${memberId}`);
      setMembers(prev => prev.filter(m => m.id !== memberId)); 
    } catch (error) {
      alert('Failed to remove member.');
    }
  };

  // Helper to render accordion lists
  const renderAccordionSection = (title, items, isClass = false) => {
    if (!items || items.length === 0) return null;

    // One accordion item. `categoryName` stays the real category key (e.g.
    // "CLASS 11 - A"); `displayTitle` is what's shown (e.g. "Section A").
    const renderCategoryItem = (categoryName, displayTitle) => {
        const isExpanded = expandedSection === categoryName;
        const isCategorySelected = selectedCategories.includes(categoryName);
        const categoryUsers = usersList.filter(u =>
            isClass ? u.class_name === categoryName : u.role === categoryName
        );

        return (
            <div key={categoryName} className="border border-zinc-200 rounded-lg overflow-hidden bg-white shadow-sm transition-all">
                <div className="flex items-center justify-between p-3 cursor-pointer hover:bg-zinc-50 transition-colors" onClick={() => toggleSection(categoryName)}>
                    <div className="flex items-center gap-2">
                        <div className="text-zinc-400">
                            {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </div>
                        <span className="text-sm font-semibold text-zinc-800">{displayTitle}</span>
                        <span className="text-xs text-zinc-500 bg-zinc-100 px-2 py-0.5 rounded-full font-medium">{categoryUsers.length}</span>
                    </div>
                    <button
                        onClick={(e) => { e.stopPropagation(); toggleCategory(categoryName); }}
                        className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wide transition-all ${
                            isCategorySelected
                            ? 'bg-primary/10 text-primary hover:bg-primary/20'
                            : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
                        }`}
                    >
                        {isCategorySelected ? 'Deselect All' : 'Select All'}
                    </button>
                </div>

                {isExpanded && categoryUsers.length > 0 && (
                    <div className="p-3 bg-zinc-50/50 border-t border-zinc-100 flex flex-wrap gap-2">
                        {categoryUsers.map(u => {
                            const isUserSelected = selectedUserIds.includes(u.id) || isCategorySelected;
                            return (
                                <button
                                    key={`user-${u.id}`}
                                    onClick={() => { if (!isCategorySelected) toggleUser(u.id); }}
                                    disabled={isCategorySelected}
                                    className={`px-3 py-1.5 rounded-full text-xs font-semibold ring-1 ring-inset transition-all flex items-center gap-1.5 ${
                                        isUserSelected
                                        ? 'bg-blue-600 text-white ring-blue-600 shadow-sm opacity-100'
                                        : 'bg-white text-zinc-700 ring-zinc-200 hover:bg-zinc-50'
                                    } ${isCategorySelected && !selectedUserIds.includes(u.id) ? 'opacity-60 cursor-not-allowed' : ''}`}
                                >
                                    {u.name} {isUserSelected && <Check className="size-3" />}
                                </button>
                            );
                        })}
                    </div>
                )}
                {isExpanded && categoryUsers.length === 0 && (
                    <div className="p-3 bg-zinc-50/50 border-t border-zinc-100 text-xs text-zinc-400 italic">
                        No individuals found.
                    </div>
                )}
            </div>
        );
    };

    // Classes: nest each section under its class name (Pattern B).
    if (isClass) {
        const groups = groupClassLabels(items);
        return (
            <div className="space-y-2.5">
                <h3 className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">{title}</h3>
                <div className="space-y-3">
                    {groups.map(g => (
                        g.hasSections ? (
                            // A class with sections is one visually-contained block: a
                            // header bar naming the class, with its sections nested inside
                            // a tinted container so they clearly belong to that class.
                            <div key={g.className} className="rounded-xl border border-zinc-200 bg-zinc-50/60 overflow-hidden shadow-sm">
                                <div className="flex items-center gap-2 px-3.5 py-2.5 bg-zinc-100/80 border-b border-zinc-200">
                                    <GraduationCap className="size-4 text-primary shrink-0" />
                                    <span className="text-sm font-bold text-zinc-800 tracking-tight">{g.className}</span>
                                    <span className="ml-auto text-[10px] font-semibold text-zinc-500 bg-white px-2 py-0.5 rounded-full ring-1 ring-inset ring-zinc-200">
                                        {g.rows.length} section{g.rows.length === 1 ? '' : 's'}
                                    </span>
                                </div>
                                <div className="p-2.5 space-y-2">
                                    {g.rows.map(r => renderCategoryItem(r.label, `Section ${r.section}`))}
                                </div>
                            </div>
                        ) : (
                            <React.Fragment key={g.className}>{renderCategoryItem(g.rows[0].label, g.rows[0].label)}</React.Fragment>
                        )
                    ))}
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-2.5">
            <h3 className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">{title}</h3>
            <div className="space-y-2">
                {items.map(categoryName => renderCategoryItem(categoryName, categoryName))}
            </div>
        </div>
    );
  };

  const handleKeyPress = (e) => { if (e.key === 'Enter' && !isSaving && hasEditRights) handleSaveChanges(); };
  const handleBackClick = () => { if (isEmbedded && onBack) onBack(); else navigate('/WhatsAppLayout', { state: { selectedGroup: group } }); };
  const imageSourceForDisplay = getProfileImageSource(group.group_dp_url);

  return (
    <div className={`flex flex-col bg-white w-full shadow-sm animate-in slide-in-from-right-8 duration-300 ${isEmbedded ? 'h-full' : 'max-w-2xl mx-auto border-x border-zinc-200 min-h-[calc(100vh-64px)]'}`}>
      
      {isViewerVisible && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/90 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setViewerVisible(false)}>
          <div className="relative max-w-4xl w-full h-full flex items-center justify-center p-4">
            <button onClick={() => setViewerVisible(false)} className="absolute top-6 right-6 p-2 text-white/70 hover:text-white transition-colors bg-white/10 rounded-full z-10"><EyeOff className="size-6" /></button>
            <img src={imageSourceForDisplay} alt="Group profile enlarged" className="max-w-full max-h-full object-contain rounded-lg shadow-2xl" onClick={(e) => e.stopPropagation()} />
          </div>
        </div>,
        document.body
      )}

      {/* Add Member Modal - PORTALED */}
      {isAddModalOpen && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setIsAddModalOpen(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md mx-4 overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between bg-zinc-50">
              <h2 className="font-semibold text-zinc-900">Add Members</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 hover:bg-zinc-200 rounded-full text-zinc-500 transition-colors"><X className="size-5" /></button>
            </div>
            
        <div className="p-5 max-h-[60vh] overflow-y-auto custom-scrollbar space-y-6">
    {isLoadingOptions ? (
        <div className="flex items-center justify-center py-8 gap-2 text-zinc-500">
            <Loader2 className="size-5 animate-spin text-primary" />
            <span className="text-sm font-medium">Loading options...</span>
        </div>
    ) : (
        <>
            {renderAccordionSection('Staff Roles', options.roles, false)}
            {renderAccordionSection('Classes', options.classes, true)}
            {options.roles.length === 0 && options.classes.length === 0 && (
                <p className="text-sm text-zinc-400 text-center py-4">No options found.</p>
            )}
        </>
    )}
</div>
            
            <div className="px-5 py-4 border-t border-zinc-100 bg-zinc-50">
              <button 
                onClick={handleAddMembersSubmit} 
                disabled={isAddingMembers || (selectedCategories.length === 0 && selectedUserIds.length === 0)} 
                className="w-full h-10 bg-primary hover:bg-primary/90 text-white rounded-md font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:bg-zinc-300 disabled:cursor-not-allowed"
              >
                {isAddingMembers ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
                {isAddingMembers ? 'Adding...' : 'Add Selected Members'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <div className="flex items-center px-4 py-3 border-b border-zinc-200 bg-zinc-50 shrink-0">
        <button onClick={handleBackClick} className="p-2 mr-2 hover:bg-zinc-200 rounded-full text-zinc-500 hover:text-zinc-900 transition-colors"><MdArrowBack className="size-5" /></button>
        <h1 className="text-lg font-semibold text-zinc-900 tracking-tight">Group Settings</h1>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-8">
        
        <div className="flex flex-col items-center justify-center space-y-4">
          <div className="relative group">
            <button onClick={() => setViewerVisible(true)} className="relative block">
              <img src={imageSourceForDisplay} alt="Group profile" className="size-32 sm:size-40 rounded-full bg-zinc-100 object-cover cursor-pointer hover:opacity-95 transition-opacity ring-4 ring-white shadow-md" />
              <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 rounded-full pointer-events-none backdrop-blur-[1px]"><Eye className="text-white size-8 drop-shadow-md" /></div>
            </button>
            {hasEditRights && (
              <div className="absolute bottom-0 right-0 sm:bottom-1 sm:right-1">
                <input type="file" accept="image/*" className="hidden" id="group-dp-upload" onChange={handlePickImage} disabled={isSaving} />
                <label htmlFor="group-dp-upload" className="flex items-center justify-center size-10 sm:size-11 bg-primary hover:bg-primary/90 text-white rounded-full cursor-pointer shadow-lg transition-colors ring-4 ring-white"><Camera className="size-5" /></label>
              </div>
            )}
          </div>
          <div className="text-center">
            <h2 className="text-xl font-semibold text-zinc-900 tracking-tight">{group.name}</h2>
            <p className="text-xs font-medium text-zinc-500 mt-1 uppercase tracking-wider">Group Icon</p>
          </div>
        </div>

        <div className="space-y-6 pt-4 border-t border-zinc-100">
          <div className="space-y-1.5">
            <label htmlFor="groupName" className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">Group Name <span className="text-red-500">*</span></label>
            <input type="text" id="groupName" value={groupName} onChange={(e) => setGroupName(e.target.value)} onKeyPress={handleKeyPress} disabled={!hasEditRights || isSaving} placeholder="Enter group name" className="h-9 w-full bg-white border border-zinc-200 rounded-md px-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/40 shadow-sm transition-colors disabled:bg-zinc-50 disabled:text-zinc-500" />
          </div>

          {hasEditRights && (
            <div className="bg-zinc-50 rounded-lg p-4 ring-1 ring-inset ring-black/5 flex items-start justify-between">
              <div className="flex flex-col pr-4">
                <span className="text-sm font-semibold text-zinc-900 flex items-center gap-2"><Megaphone className="size-4 text-primary" />Announcement Mode</span>
                <span className="text-[11px] font-medium text-zinc-500 mt-1 leading-relaxed max-w-sm">When enabled, only Admins and authorized roles can send messages.</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer mt-1 shrink-0">
                <input type="checkbox" className="sr-only peer" checked={isReadOnly} onChange={() => setIsReadOnly(!isReadOnly)} disabled={isSaving} />
                <div className="w-9 h-5 bg-zinc-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>
          )}

          <div className="pt-6 mt-6 border-t border-zinc-100">
            <div className="flex items-center justify-between mb-4">
                <h3 className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                Group Members ({members.length})
                </h3>
                {canManageMembers && (
                    <button onClick={() => setIsAddModalOpen(true)} className="flex items-center gap-1.5 text-xs font-semibold text-primary hover:bg-primary/10 px-2 py-1 rounded-md transition-colors">
                        <UserPlus className="size-3.5" /> Add Members
                    </button>
                )}
            </div>
            
            {isLoadingMembers ? (
              <div className="flex justify-center p-4"><Loader2 className="size-5 animate-spin text-zinc-400" /></div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto custom-scrollbar pr-2">
                {members.map(member => {
                  const isCreatorMember = member.id === group.created_by;
                  const isMemberAdmin = isCreatorMember || member.is_admin === 1 || member.is_admin === true;
                  return (
                  <div key={member.id} className="flex items-center justify-between bg-white border border-zinc-100 p-2.5 rounded-lg shadow-sm group">
                    <div className="flex items-center gap-3 min-w-0">
                        <img src={getProfileImageSource(member.profile_pic)} alt={member.name} className="size-9 rounded-full bg-zinc-100 object-cover shrink-0 border border-zinc-200" />
                        <div className="flex flex-col min-w-0">
                        <span className="text-sm font-semibold text-zinc-900 truncate">
                            {member.name} {isMemberAdmin && <span className="text-[10px] text-primary ml-1 bg-primary/10 px-1.5 py-0.5 rounded-full">Admin</span>}
                        </span>
                        <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider">{member.role}</span>
                        </div>
                    </div>

                    {canManageMembers && !isCreatorMember && (
                      <button onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect();
                          const W = 192, H = 104;
                          let left = r.right - W;
                          let top = r.bottom + 6;
                          if (left < 8) left = 8;
                          if (left + W > window.innerWidth - 8) left = window.innerWidth - W - 8;
                          if (top + H > window.innerHeight - 8) top = r.top - H - 6;
                          setMemberMenu({ member, top, left });
                        }}
                        className="p-1.5 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-md transition-colors shrink-0" title="Member options">
                        <MoreVertical className="size-4" />
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-zinc-200 bg-zinc-50 shrink-0 flex flex-col sm:flex-row gap-3">
        {hasEditRights && (
          <button onClick={handleSaveChanges} disabled={isSaving || !groupName.trim() || (groupName === group.name && isReadOnly === (group.is_read_only === 1 || group.is_read_only === true))} className="w-full sm:flex-1 h-12 sm:h-10 flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-white rounded-lg sm:rounded-md font-semibold text-[15px] sm:text-sm shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            {isSaving ? <Loader2 className="size-[18px] sm:size-4 animate-spin shrink-0" /> : <Save className="size-[18px] sm:size-4 shrink-0" />}
            <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
          </button>
        )}
        {hasDeleteRights && (
          <button onClick={handleDeleteGroup} disabled={isSaving} className="w-full sm:flex-1 h-12 sm:h-10 px-6 flex items-center justify-center gap-2 bg-white text-red-600 hover:bg-red-50 ring-1 ring-inset ring-red-200 hover:ring-red-300 rounded-lg sm:rounded-md font-semibold text-[15px] sm:text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm">
            <Trash2 className="size-[18px] sm:size-4 shrink-0" />
            <span>Delete Group</span>
          </button>
        )}
      </div>

      {memberMenu && createPortal(
        <div className="fixed inset-0 z-[1100]" onClick={() => setMemberMenu(null)}>
          <div className="absolute bg-white rounded-md shadow-xl ring-1 ring-black/5 py-1 w-48 animate-in fade-in zoom-in-95 duration-150"
            style={{ top: memberMenu.top, left: memberMenu.left }}
            onClick={(e) => e.stopPropagation()}>
            <button onClick={() => handleToggleAdmin(memberMenu.member)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-zinc-50 transition-colors text-left">
              <ShieldCheck className="size-4 text-primary shrink-0" />
              <span className="text-sm font-medium text-zinc-700">{(memberMenu.member.is_admin === 1 || memberMenu.member.is_admin === true) ? 'Dismiss as admin' : 'Make admin'}</span>
            </button>
            <button onClick={() => { const m = memberMenu.member; setMemberMenu(null); handleRemoveMember(m.id, m.name); }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-red-50 transition-colors text-left">
              <Trash2 className="size-4 text-red-500 shrink-0" />
              <span className="text-sm font-medium text-red-600">Remove from group</span>
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default GroupSettingsScreen;