package storage

import (
	"encoding/json"
	"fmt"
	"path/filepath"

	"github.com/dgraph-io/badger/v4"
	"academia-p2p/pkg/types"
)

type DOIStore struct {
	db *badger.DB
}

func NewDOIStore(dataDir string) (*DOIStore, error) {
	opts := badger.DefaultOptions(filepath.Join(dataDir, "doi.db"))
	db, err := badger.Open(opts)
	if err != nil {
		return nil, fmt.Errorf("failed to open BadgerDB: %w", err)
	}
	return &DOIStore{db: db}, nil
}

func (s *DOIStore) Close() error {
	return s.db.Close()
}

func (s *DOIStore) SaveDOIRecord(record *types.DOIRecord) error {
	return s.db.Update(func(txn *badger.Txn) error {
		data, err := json.Marshal(record)
		if err != nil {
			return err
		}
		key := []byte("doi:" + record.DOI)
		return txn.Set(key, data)
	})
}

func (s *DOIStore) GetDOIRecord(doi string) (*types.DOIRecord, error) {
	var record types.DOIRecord
	err := s.db.View(func(txn *badger.Txn) error {
		item, err := txn.Get([]byte("doi:" + doi))
		if err != nil {
			return err
		}
		return item.Value(func(val []byte) error {
			return json.Unmarshal(val, &record)
		})
	})
	if err != nil {
		return nil, err
	}
	return &record, nil
}

func (s *DOIStore) DOIIsRegistered(doi string) (bool, error) {
	err := s.db.View(func(txn *badger.Txn) error {
		_, err := txn.Get([]byte("doi:" + doi))
		return err
	})
	if err == badger.ErrKeyNotFound {
		return false, nil
	}
	return err == nil, err
}

func (s *DOIStore) ListDOIs(limit int, offset int) ([]*types.DOIRecord, error) {
	var records []*types.DOIRecord
	count := 0
	skipped := 0

	err := s.db.View(func(txn *badger.Txn) error {
		opts := badger.DefaultIteratorOptions
		opts.PrefetchSize = 10
		it := txn.NewIterator(opts)
		defer it.Close()

		prefix := []byte("doi:")
		for it.Seek(prefix); it.ValidForPrefix(prefix); it.Next() {
			if skipped < offset {
				skipped++
				continue
			}
			if limit > 0 && count >= limit {
				break
			}
			item := it.Item()
			var record types.DOIRecord
			err := item.Value(func(val []byte) error {
				return json.Unmarshal(val, &record)
			})
			if err != nil {
				return err
			}
			records = append(records, &record)
			count++
		}
		return nil
	})
	return records, err
}

func (s *DOIStore) SaveReview(review *types.Review) error {
	return s.db.Update(func(txn *badger.Txn) error {
		data, err := json.Marshal(review)
		if err != nil {
			return err
		}
		key := []byte("review:" + review.ReviewID)
		if err := txn.Set(key, data); err != nil {
			return err
		}
		
		doiKey := []byte("doi_reviews:" + review.DOI + ":" + review.ReviewID)
		return txn.Set(doiKey, []byte(review.ReviewID))
	})
}

func (s *DOIStore) GetReviewsForDOI(doi string) ([]*types.Review, error) {
	var reviews []*types.Review
	
	err := s.db.View(func(txn *badger.Txn) error {
		opts := badger.DefaultIteratorOptions
		it := txn.NewIterator(opts)
		defer it.Close()

		prefix := []byte("doi_reviews:" + doi + ":")
		for it.Seek(prefix); it.ValidForPrefix(prefix); it.Next() {
			item := it.Item()
			err := item.Value(func(val []byte) error {
				reviewID := string(val)
				reviewItem, err := txn.Get([]byte("review:" + reviewID))
				if err != nil {
					return err
				}
				var review types.Review
				err = reviewItem.Value(func(reviewVal []byte) error {
					return json.Unmarshal(reviewVal, &review)
				})
				if err != nil {
					return err
				}
				reviews = append(reviews, &review)
				return nil
			})
			if err != nil {
				return err
			}
		}
		return nil
	})
	return reviews, err
}

func (s *DOIStore) UpdateReviewCount(doi string) error {
	return s.db.Update(func(txn *badger.Txn) error {
		item, err := txn.Get([]byte("doi:" + doi))
		if err != nil {
			return err
		}
		var record types.DOIRecord
		err = item.Value(func(val []byte) error {
			return json.Unmarshal(val, &record)
		})
		if err != nil {
			return err
		}
		record.ReviewCount++
		data, err := json.Marshal(&record)
		if err != nil {
			return err
		}
		return txn.Set([]byte("doi:" + doi), data)
	})
}
