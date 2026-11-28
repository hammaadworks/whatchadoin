import * as React from 'react';
import { useState, useEffect } from 'react';
import { Trash2, X, Globe } from 'lucide-react';
import { moveItemRelativeTo } from '../hooks/useDragReorder';
import OrderControls from './OrderControls';
import ConfirmModal from './ConfirmModal';
import { sanitizeEntities, formatCompactDuration } from '../utils';
import { storageManager } from '../services/storageManager';

export interface QuickTask {
  isPublic?: boolean;
  id: string;
  name: string;
  completed: boolean;
  createdAt?: string;
  completedAt?: string;
}

export default function TasksPane({ isPublicView }: { isPublicView?: boolean }) {
  const [quickTasks, setQuickTasks] = useState<QuickTask[]>(() => {
    return sanitizeEntities<QuickTask>(storageManager.getQuickTasks() as any);
  });
  const [newQuickTask, setNewQuickTask] = useState('');
  const [newTaskPublic, setNewTaskPublic] = useState(true);
  const [confirmConfig, setConfirmConfig] = useState<any>(null);
  const taskInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    storageManager.updateQuickTasks(quickTasks as any);
  }, [quickTasks]);

  useEffect(() => {
    const handleUpdate = () => {
      const tasks = storageManager.getQuickTasks();
      setQuickTasks(sanitizeEntities<QuickTask>(tasks as any));
    };
    window.addEventListener('whatchadoin_quick_tasks_updated', handleUpdate);
    const unsub = storageManager.subscribe((state) => {
      setQuickTasks(sanitizeEntities<QuickTask>(state.tasks.quick as any));
    });
    return () => {
      window.removeEventListener('whatchadoin_quick_tasks_updated', handleUpdate);
      unsub();
    };
  }, []);

  useEffect(() => {
    const handleFabAddTask = () => {
      taskInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        taskInputRef.current?.focus();
      }, 50);
    };
    window.addEventListener('fab:add-task', handleFabAddTask);
    return () => window.removeEventListener('fab:add-task', handleFabAddTask);
  }, []);

  const activeTasks = quickTasks.filter(t => !t.completed && (!isPublicView || t.isPublic || (t.name || '').includes('[public]')));
  const completedTasks = quickTasks.filter(t => t.completed && (!isPublicView || t.isPublic || (t.name || '').includes('[public]')));

  const toggleTask = (id: string) => {
    const now = new Date().toISOString();
    setQuickTasks(quickTasks.map(t => {
      if (t.id !== id) return t;
      const isCompleting = !t.completed;
      return {
        ...t,
        completed: isCompleting,
        completedAt: isCompleting ? (t.completedAt || now) : undefined
      };
    }));
  };

  const deleteTaskAndEdit = (task: QuickTask) => {
    setNewQuickTask(task.name || '');
    setQuickTasks(quickTasks.filter(t => t.id !== task.id));
  };

  const confirmDeleteAllCompleted = () => {
    setConfirmConfig({
      title: 'Delete All Completed Tasks',
      message: 'Are you sure you want to delete all completed tasks? This cannot be undone.',
      isDanger: true,
      onConfirm: () => {
        setQuickTasks(quickTasks.filter(t => !t.completed));
        setConfirmConfig(null);
      },
      onCancel: () => setConfirmConfig(null)
    });
  };

  const renderTask = (task: QuickTask, idx: number, list: QuickTask[]) => {
    const timeInfo = formatCompactDuration(task.createdAt, task.completedAt, task.completed, task.id);
    
    return (
      <div 
        key={task.id} 
        className={`item-card ${task.completed ? 'scratched' : ''}`}
        style={{ 
          display: 'flex', alignItems: 'flex-start', gap: '8px', 
          padding: '12px 14px', 
          background: 'var(--surface-light)',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          transition: 'all 0.2s',
          minHeight: '52px',
          minWidth: 0,
        }}
      >
        <OrderControls
          canMoveUp={idx > 0}
          canMoveDown={idx < list.length - 1}
          onMoveUp={() => setQuickTasks(prev => moveItemRelativeTo(prev, task, list[idx - 1], 'before'))}
          onMoveDown={() => setQuickTasks(prev => moveItemRelativeTo(prev, task, list[idx + 1], 'after'))}
        />
        <input name="auto_field_40" 
          type="checkbox"
          className="checkbox-square"
          checked={task.completed}
          onChange={() => toggleTask(task.id)}
          style={{ cursor: 'pointer', '--accent': '#1982C4', flexShrink: 0, marginTop: '2px' } as React.CSSProperties}
        />
        <span className="item-title" style={{ 
          color: task.completed ? 'var(--text-secondary)' : 'var(--text-primary)', 
          fontSize: '15px',
          flex: 1,
          wordBreak: 'break-word',
          whiteSpace: 'pre-wrap',
          minWidth: 0,
          lineHeight: '1.4'
        }}>
          {task.name}
        </span>
        {timeInfo && (
          <span 
            title={timeInfo.fullText}
            style={{ 
              fontSize: '11px', 
              fontWeight: 600, 
              padding: '2px 7px', 
              borderRadius: '10px', 
              background: task.completed ? 'rgba(255, 255, 255, 0.06)' : 'rgba(25, 130, 196, 0.15)', 
              border: task.completed ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(25, 130, 196, 0.3)', 
              color: task.completed ? 'var(--text-secondary)' : '#1982C4', 
              whiteSpace: 'nowrap',
              flexShrink: 0,
              marginTop: '2px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              cursor: 'help'
            }}
          >
            {timeInfo.isCompleted && <span style={{fontSize: '9px'}}>✓</span>}
            {timeInfo.formatted}
          </span>
        )}
        {task.completed && (
          <button 
            className="icon-btn"
            onClick={() => deleteTaskAndEdit(task)}
            style={{ padding: '4px', color: 'var(--danger)', opacity: 0.8, flexShrink: 0 }}
            title="Delete"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="tasks-pane-container" style={{ minWidth: 0, width: '100%' }}>
      <div className="tasks-content-wrapper" style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '100%', width: '100%', margin: '0 auto', minWidth: 0 }}>
        <div style={{ position: 'relative', width: '100%', minWidth: 0 }}>
          <input name="auto_field_41" 
            ref={taskInputRef}
            type="text"
            placeholder="+ Add a new task..."
            value={newQuickTask}
            onChange={(e) => setNewQuickTask(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newQuickTask.trim()) {
                const taskName = newQuickTask.trim();
                setQuickTasks([{ id: crypto.randomUUID(), name: taskName, completed: false, isPublic: newTaskPublic, createdAt: new Date().toISOString() }, ...quickTasks]);
                setNewQuickTask('');
              }
            }}
            style={{
              width: '100%',
              padding: '16px',
              paddingRight: '48px',
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid var(--panel-border)',
              borderRadius: '12px',
              color: 'var(--text-primary)',
              fontSize: '16px',
              outline: 'none',
              boxShadow: '0 4px 12px rgba(0,0,0,0.1)'
            }}
          />
          {newQuickTask && (
            <button 
              className="icon-btn"
              onClick={() => setNewQuickTask('')}
              style={{
                position: 'absolute',
                right: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                padding: '4px',
                color: 'var(--text-secondary)'
              }}
            >
              <X size={18} />
            </button>
          )}
        </div>
        
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingLeft: '4px', cursor: 'pointer' }} onClick={() => setNewTaskPublic(!newTaskPublic)}>
            <span style={{ fontSize: '12px', color: !newTaskPublic ? 'var(--danger)' : 'var(--text-secondary)', fontWeight: !newTaskPublic ? 600 : 400, opacity: !newTaskPublic ? 1 : 0.6 }}>Private</span>
            <label className="ios-switch" onClick={(e) => e.stopPropagation()}>
                <input 
                    type="checkbox" 
                    id="new-task-public"
                    checked={newTaskPublic}
                    onChange={(e) => setNewTaskPublic(e.target.checked)}
                />
                <span className="ios-slider"></span>
            </label>
            <span style={{ fontSize: '12px', color: newTaskPublic ? 'var(--success)' : 'var(--text-secondary)', fontWeight: newTaskPublic ? 600 : 400, display: 'flex', alignItems: 'center', gap: '4px', opacity: newTaskPublic ? 1 : 0.6 }}>
                <Globe size={12} /> Public (Visible to others)
            </span>
        </div>

        {quickTasks.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
            <div className="tasks-grid">
              {activeTasks.map((t, idx) => renderTask(t, idx, activeTasks))}
            </div>
            
            {completedTasks.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', margin: '16px 0 8px 0', justifyContent: 'space-between' }}>
                <span style={{ 
                  padding: '0 12px 0 0', 
                  fontSize: '12px', 
                  color: 'var(--text-secondary)',
                  fontWeight: 500
                }}>
                  Completed
                </span>
                <div style={{ flex: 1, height: '1px', background: 'var(--panel-border)' }}></div>
                <button 
                   onClick={confirmDeleteAllCompleted}
                   className="icon-btn"
                   style={{ background: 'none', border: 'none', color: 'var(--danger)', fontSize: '12px', cursor: 'pointer', padding: '4px 8px', fontWeight: 500, opacity: 0.8 }}>
                   Delete all
                </button>
              </div>
            )}
            
            <div className="tasks-grid">
              {completedTasks.map((t, idx) => renderTask(t, idx, completedTasks))}
            </div>
          </div>
        ) : (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '15px' }}>
            No tasks yet. Add one above!
          </div>
        )}
      </div>

      {confirmConfig && (
        <ConfirmModal
          title={confirmConfig.title}
          message={confirmConfig.message}
          isDanger={confirmConfig.isDanger}
          onConfirm={confirmConfig.onConfirm}
          onCancel={confirmConfig.onCancel}
          cancelText="Cancel"
          confirmText="Yes, delete all"
        />
      )}
    </div>
  );
}
