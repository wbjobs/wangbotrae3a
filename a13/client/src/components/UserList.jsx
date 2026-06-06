export default function UserList({ users, isOnline }) {
  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <span style={styles.status}>
          Status: {isOnline ? (
            <span style={{ ...styles.statusDot, backgroundColor: '#4CAF50' }}></span>
          ) : (
            <span style={{ ...styles.statusDot, backgroundColor: '#f44336' }}></span>
          )}
          <span style={styles.statusText}>{isOnline ? 'Online' : 'Offline'}</span>
        </span>
      </div>
      <div style={styles.userList}>
        {users.map((user, index) => (
          <div key={user.clientId || index} style={styles.userItem}>
            <div 
              style={{ 
                ...styles.userAvatar, 
                backgroundColor: user.color 
              }}
            >
              {user.id ? user.id.charAt(0).toUpperCase() : 'U'}
            </div>
            <span style={styles.userName}>
              {user.id || 'Anonymous'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const styles = {
  container: {
    padding: '16px',
    backgroundColor: '#252526',
    borderLeft: '1px solid #3e3e42',
    minWidth: '200px',
  },
  header: {
    marginBottom: '16px',
    paddingBottom: '12px',
    borderBottom: '1px solid #3e3e42',
  },
  status: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '14px',
    color: '#cccccc',
  },
  statusDot: {
    width: '10px',
    height: '10px',
    borderRadius: '50%',
  },
  statusText: {
    fontWeight: 500,
  },
  userList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  userItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '8px',
    borderRadius: '6px',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  userAvatar: {
    width: '32px',
    height: '32px',
    borderRadius: '50%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'white',
    fontWeight: 'bold',
    fontSize: '14px',
  },
  userName: {
    color: '#d4d4d4',
    fontSize: '14px',
  },
};
